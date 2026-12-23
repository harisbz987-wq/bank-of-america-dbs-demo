import DashboardShell from "@/components/DashboardShell";
import StatusBadge from "@/components/StatusBadge";
import DisputeActions from "./DisputeActions";
import { requireRolePage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { formatDate, formatPKR } from "@/lib/format";
import Link from "next/link";

export default async function AdminDisputesPage() {
  const user = await requireRolePage(["ADMIN", "OPERATIONS"]);

  const disputes = await prisma.transactionDispute.findMany({
    orderBy: [{ createdAt: "desc" }],
    take: 200,
    include: {
      transaction: {
        include: {
          fromAccount: { select: { accountNumber: true } },
          toAccount: { select: { accountNumber: true } },
        },
      },
      user: { select: { fullName: true, email: true } },
      resolvedBy: { select: { fullName: true } },
    },
  });

  const openCount = disputes.filter((d) => d.status === "OPEN").length;
  const resolvedCount = disputes.filter((d) => d.status === "RESOLVED").length;
  const rejectedCount = disputes.filter((d) => d.status === "REJECTED").length;

  return (
    <DashboardShell user={user} title="Disputes & reversals" subtitle="Review customer transaction disputes, reverse transfers when appropriate, or reject with a note. Every decision notifies the customer and is written to the audit log.">
      <div className="grid sm:grid-cols-3 gap-4 mb-6">
        <div className="card p-4 sm:p-5">
          <div className="stat-label">Open disputes</div>
          <div className="stat-value">{openCount}</div>
          <div className="text-xs text-slate-500 mt-3">Awaiting staff review</div>
        </div>
        <div className="card p-4 sm:p-5">
          <div className="stat-label">Resolved (reversed)</div>
          <div className="stat-value">{resolvedCount}</div>
          <div className="text-xs text-slate-500 mt-3">Funds returned to sender</div>
        </div>
        <div className="card p-4 sm:p-5">
          <div className="stat-label">Rejected</div>
          <div className="stat-value">{rejectedCount}</div>
          <div className="text-xs text-slate-500 mt-3">Closed without reversal</div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200/80 bg-white/60 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="section-title">Dispute queue</h2>
            <p className="text-sm text-slate-500 mt-1">{disputes.length} dispute{disputes.length === 1 ? "" : "s"} shown (latest 200). Open disputes appear first.</p>
          </div>
          <Link href="/admin/transactions" className="text-sm font-bold text-[#0047AB] hover:text-[#E31837]">Transaction monitoring</Link>
        </div>
        <div className="p-2 md:p-3">
          <div className="overflow-x-auto">
            <table className="table">
              <caption className="sr-only">Customer transaction disputes</caption>
              <thead>
                <tr>
                  <th scope="col">Opened</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Transaction</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {disputes.map((d) => {
                  const t = d.transaction;
                  return (
                    <tr key={d.id}>
                      <td className="text-xs text-slate-500 whitespace-nowrap">{formatDate(d.createdAt)}</td>
                      <td>
                        <div className="font-medium text-slate-900 break-words">{d.user.fullName}</div>
                        <div className="text-xs text-slate-500 break-all">{d.user.email}</div>
                      </td>
                      <td className="text-sm">
                        <Link href={`/transactions/${encodeURIComponent(d.transactionRef)}`} className="font-mono text-xs font-semibold break-all">{d.transactionRef}</Link>
                        <div className="text-xs text-slate-500 mt-1 break-all">
                          {t.fromAccount?.accountNumber ?? "-"} → {t.toAccount?.accountNumber ?? "-"}
                        </div>
                        <div className="text-xs text-slate-500 mt-1">Ledger status: {t.status}</div>
                      </td>
                      <td className="font-semibold text-slate-900 whitespace-nowrap">{formatPKR(t.amount)}</td>
                      <td className="text-sm text-slate-600 max-w-[260px] break-words">{d.reason}</td>
                      <td>
                        <StatusBadge status={d.status} />
                        {d.resolutionNote && (
                          <div className="text-xs text-slate-500 mt-1 max-w-[220px] break-words">
                            {d.resolvedBy ? `${d.resolvedBy.fullName}: ` : ""}{d.resolutionNote}
                          </div>
                        )}
                        {d.resolvedAt && <div className="text-[11px] text-slate-400 mt-1 whitespace-nowrap">{formatDate(d.resolvedAt)}</div>}
                      </td>
                      <td>
                        {d.status === "OPEN" ? (
                          <DisputeActions disputeId={d.id} />
                        ) : (
                          <span className="text-xs text-slate-500">Closed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {disputes.length === 0 && (
                  <tr><td colSpan={7} className="text-center text-slate-500 py-8">No disputes have been submitted yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-500 mt-4">
        Tip: staff can also reverse a posted transfer directly from its transaction receipt page (<Link href="/admin/transactions" className="font-semibold">Transaction monitoring → View</Link>).
      </p>
    </DashboardShell>
  );
}
