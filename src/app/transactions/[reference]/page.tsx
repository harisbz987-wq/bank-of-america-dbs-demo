import DashboardShell from "@/components/DashboardShell";
import StatusBadge from "@/components/StatusBadge";
import PrintButton from "@/components/PrintButton";
import DisputeForm from "@/components/DisputeForm";
import ReverseTransferForm from "@/components/ReverseTransferForm";
import { requireUserPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { formatDate, formatPKR } from "@/lib/format";
import { txKindLabel, type TxDirection } from "@/lib/transactions";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function ReceiptPage({ params }: { params: Promise<{ reference: string }> }) {
  const user = await requireUserPage();
  const { reference } = await params;

  const txn = await prisma.cbsTransaction.findUnique({
    where: { reference },
    include: {
      fromAccount: { select: { accountNumber: true, userId: true } },
      toAccount: { select: { accountNumber: true, userId: true } },
    },
  });
  if (!txn) notFound();

  const isStaff = user.role === "ADMIN" || user.role === "OPERATIONS";
  const involved = txn.fromAccount?.userId === user.id || txn.toAccount?.userId === user.id;
  if (!isStaff && !involved) notFound();

  const myDispute = user.role === "CUSTOMER" && involved
    ? await prisma.transactionDispute.findFirst({
        where: { transactionRef: txn.reference, userId: user.id },
        orderBy: { createdAt: "desc" },
      })
    : null;
  const canDispute = user.role === "CUSTOMER" && involved && txn.type === "TRANSFER_DEBIT";
  const canReverse = isStaff && txn.type === "TRANSFER_DEBIT" && txn.status === "POSTED";

  let direction: TxDirection | null = null;
  let ownTransfer = false;
  if (txn.fromAccount?.userId === user.id && txn.toAccount?.userId === user.id) {
    ownTransfer = true;
  } else if (txn.fromAccount?.userId === user.id) {
    direction = "DEBIT";
  } else if (txn.toAccount?.userId === user.id) {
    direction = "CREDIT";
  }

  const amountNote = direction === "CREDIT" ? "Credit" : direction === "DEBIT" ? "Debit" : ownTransfer ? "Between own accounts" : null;

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "Receipt / Transaction ID", value: <span className="font-mono break-all">{txn.reference}</span> },
    { label: "Date & time", value: formatDate(txn.createdAt) },
    { label: "Type", value: txKindLabel(txn.type, ownTransfer) },
    { label: "Status", value: <StatusBadge status={txn.status} /> },
    {
      label: "Amount",
      value: (
        <span>
          <span className={direction === "CREDIT" ? "text-[#047857]" : "text-slate-900"}>{formatPKR(txn.amount)}</span>
          {amountNote && <span className="text-slate-500 font-normal"> ({amountNote})</span>}
        </span>
      ),
    },
    { label: "From account", value: txn.fromAccount ? <span className="font-mono break-all">{txn.fromAccount.accountNumber}</span> : <span className="text-slate-500 font-normal">-</span> },
    { label: "To account", value: txn.toAccount ? <span className="font-mono break-all">{txn.toAccount.accountNumber}</span> : <span className="text-slate-500 font-normal">-</span> },
    { label: "Description", value: txn.description || "-" },
  ];

  return (
    <DashboardShell
      user={user}
      title="Transaction receipt"
      subtitle="Official demo receipt for this transaction. Print it or download a PDF copy."
      actions={
        <div className="no-print flex flex-wrap gap-3 w-full sm:w-auto">
          <PrintButton />
          <a href={`/api/transactions/${encodeURIComponent(txn.reference)}/receipt`} className="btn btn-primary">Download PDF</a>
          <Link href="/transactions" className="btn btn-secondary">All transactions</Link>
        </div>
      }
    >
      <div className="card overflow-hidden max-w-3xl">
        <div className="px-5 sm:px-8 py-5 sm:py-6 border-b border-slate-200/80 bg-white/60 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#0047AB]">Bank of America</div>
            <h2 className="section-title mt-1">Transaction receipt</h2>
          </div>
          <StatusBadge status={txn.status} />
        </div>
        <div className="px-5 sm:px-8 py-4 sm:py-6">
          <dl className="grid sm:grid-cols-[220px_1fr] gap-x-6 gap-y-0 m-0">
            {rows.map((r) => (
              <div key={r.label} className="contents">
                <dt className="stat-label py-3 border-b border-slate-100">{r.label}</dt>
                <dd className="text-[15px] font-semibold text-slate-900 py-3 border-b border-slate-100 break-words m-0">{r.value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-500 mt-5 leading-6">
            This is a computer-generated demo receipt. No real banking service is connected.
          </p>
        </div>
      </div>

      {canDispute && (
        <div className="card overflow-hidden max-w-3xl mt-6 no-print">
          <div className="px-5 sm:px-8 py-4 sm:py-5 border-b border-slate-200/80 bg-white/60">
            <h2 className="section-title">Report a problem with this transfer</h2>
            <p className="text-sm text-slate-500 mt-1">Submit a dispute and bank operations will review it. If accepted, the transfer is reversed and funds are returned to the sender.</p>
          </div>
          <div className="px-5 sm:px-8 py-4 sm:py-6">
            <DisputeForm
              reference={txn.reference}
              existingStatus={myDispute?.status ?? null}
              existingReason={myDispute?.reason ?? null}
              reversed={txn.status === "REVERSED"}
            />
          </div>
        </div>
      )}

      {canReverse && (
        <div className="card overflow-hidden max-w-3xl mt-6 no-print">
          <div className="px-5 sm:px-8 py-4 sm:py-5 border-b border-slate-200/80 bg-white/60">
            <h2 className="section-title">Staff action — reverse this transfer</h2>
            <p className="text-sm text-slate-500 mt-1">Bank operations / admin only. The recipient&apos;s available balance is checked before the reversal is posted.</p>
          </div>
          <div className="px-5 sm:px-8 py-4 sm:py-6">
            <ReverseTransferForm reference={txn.reference} />
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
