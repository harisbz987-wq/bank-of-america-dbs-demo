import DashboardShell from "@/components/DashboardShell";
import StatusBadge from "@/components/StatusBadge";
import { requireRolePage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { formatDate, formatPKR } from "@/lib/format";
import {
  ADMIN_TX_STATUS_FILTERS,
  ADMIN_TX_TYPE_FILTERS,
  txKindLabel,
} from "@/lib/transactions";
import {
  ADMIN_TX_EXPORT_LIMIT,
  ADMIN_TX_PAGE_LIMIT,
  adminTxQueryString,
  buildAdminTxWhere,
  parseAdminTxFilters,
} from "@/lib/admin-transactions";
import Link from "next/link";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminTransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRolePage(["ADMIN", "OPERATIONS"]);
  const sp = await searchParams;
  const filters = parseAdminTxFilters(sp);
  const where = buildAdminTxWhere(filters);
  const queryString = adminTxQueryString(filters);

  const items = await prisma.cbsTransaction.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: ADMIN_TX_PAGE_LIMIT,
    include: {
      fromAccount: { select: { accountNumber: true, userId: true } },
      toAccount: { select: { accountNumber: true, userId: true } },
      disputes: { select: { id: true, status: true }, orderBy: { createdAt: "desc" } },
    },
  });

  const userIds = Array.from(
    new Set(
      items
        .flatMap((i) => [i.fromAccount?.userId, i.toAccount?.userId])
        .filter((v): v is string => Boolean(v)),
    ),
  );
  const owners = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
    : [];
  const ownerMap = new Map(owners.map((u) => [u.id, u.fullName]));

  return (
    <DashboardShell user={user} title="Transaction monitoring" subtitle="Monitor posted account transactions, filter by date or amount, export the filtered ledger to CSV, and open a row to reverse a transfer or review its receipt.">
      <div className="card p-4 sm:p-6 mb-6">
        <form method="GET" action="/admin/transactions" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div className="lg:col-span-2">
            <label className="label" htmlFor="admin-tx-q">Search</label>
            <input id="admin-tx-q" name="q" type="search" defaultValue={filters.q} placeholder="Reference, description, account" className="input" />
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-type">Type</label>
            <select id="admin-tx-type" name="type" defaultValue={filters.type} className="input">
              {ADMIN_TX_TYPE_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-status">Status</label>
            <select id="admin-tx-status" name="status" defaultValue={filters.status} className="input">
              {ADMIN_TX_STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-from">From date</label>
            <input id="admin-tx-from" name="from" type="date" defaultValue={filters.from} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-to">To date</label>
            <input id="admin-tx-to" name="to" type="date" defaultValue={filters.to} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-min">Min amount (PKR)</label>
            <input id="admin-tx-min" name="min" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={filters.min} placeholder="0.00" className="input" />
          </div>
          <div>
            <label className="label" htmlFor="admin-tx-max">Max amount (PKR)</label>
            <input id="admin-tx-max" name="max" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={filters.max} placeholder="Any" className="input" />
          </div>
          <div className="flex flex-col sm:flex-row gap-3 lg:col-span-2">
            <button type="submit" className="btn btn-primary w-full sm:flex-1">Apply filters</button>
            <Link href="/admin/transactions" className="btn btn-secondary w-full sm:w-auto text-center">Reset</Link>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 lg:col-span-2 lg:justify-end">
            <a href={`/api/admin/transactions?${queryString ? `${queryString}&` : ""}format=csv`} className="btn btn-secondary w-full sm:w-auto text-center">
              Export CSV (max {ADMIN_TX_EXPORT_LIMIT})
            </a>
          </div>
        </form>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200/80 bg-white/60 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="section-title">All transactions</h2>
            <p className="text-sm text-slate-500 mt-1">{items.length} transaction{items.length === 1 ? "" : "s"} shown (latest {ADMIN_TX_PAGE_LIMIT} max; use Export CSV for up to {ADMIN_TX_EXPORT_LIMIT}).</p>
          </div>
          <Link href="/admin/disputes" className="text-sm font-bold text-[#0047AB] hover:text-[#E31837]">Open disputes</Link>
        </div>
        <div className="p-2 md:p-3">
          <div className="overflow-x-auto">
            <table className="table">
              <caption className="sr-only">All bank transactions</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Transaction ID</th>
                  <th scope="col">Type</th>
                  <th scope="col">From account</th>
                  <th scope="col">To account</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Description</th>
                  <th scope="col">Dispute</th>
                  <th scope="col">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => {
                  const sameOwner = Boolean(t.fromAccount?.userId && t.fromAccount.userId === t.toAccount?.userId);
                  const openDispute = t.disputes.find((d) => d.status === "OPEN");
                  return (
                    <tr key={t.id}>
                      <td className="text-slate-500 whitespace-nowrap text-[13px]">{formatDate(t.createdAt)}</td>
                      <td className="font-mono text-[12px] break-all">{t.reference}</td>
                      <td>{txKindLabel(t.type, sameOwner)}</td>
                      <td className="text-sm">
                        {t.fromAccount ? (
                          <>
                            <div className="font-mono text-[12px] break-all">{t.fromAccount.accountNumber}</div>
                            <div className="text-xs text-slate-500">{ownerMap.get(t.fromAccount.userId ?? "") ?? "Unlinked"}</div>
                          </>
                        ) : "-"}
                      </td>
                      <td className="text-sm">
                        {t.toAccount ? (
                          <>
                            <div className="font-mono text-[12px] break-all">{t.toAccount.accountNumber}</div>
                            <div className="text-xs text-slate-500">{ownerMap.get(t.toAccount.userId ?? "") ?? "Unlinked"}</div>
                          </>
                        ) : "-"}
                      </td>
                      <td className="font-semibold text-slate-900 whitespace-nowrap">{formatPKR(t.amount)}</td>
                      <td><StatusBadge status={t.status} /></td>
                      <td className="text-sm text-slate-600 break-words max-w-[240px]">{t.description || "-"}</td>
                      <td>
                        {openDispute ? (
                          <Link href="/admin/disputes" className="badge badge-amber no-underline">Open dispute</Link>
                        ) : t.disputes.length > 0 ? (
                          <span className="text-xs text-slate-500">{t.disputes[0].status}</span>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td><Link href={`/transactions/${encodeURIComponent(t.reference)}`} className="text-sm font-bold">View</Link></td>
                    </tr>
                  );
                })}
                {items.length === 0 && <tr><td colSpan={10} className="text-center text-slate-500 py-8">No transactions match your filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
