import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export type TxDirection = "CREDIT" | "DEBIT";
export type TxCategory = "TRANSFER" | "BILL_PAYMENT" | "ADJUSTMENT";

export type TxView = {
  reference: string;
  rawType: string;
  category: TxCategory;
  direction: TxDirection;
  ownTransfer: boolean;
  amount: number; // paisa
  status: string;
  description: string;
  createdAt: Date;
  fromAccountNumber: string | null;
  toAccountNumber: string | null;
  accountNumber: string; // the customer's account this entry belongs to
  counterparty: string | null;
};

export type AccountTxView = {
  reference: string;
  rawType: string;
  category: TxCategory;
  direction: TxDirection;
  amount: number; // paisa
  status: string;
  description: string;
  createdAt: Date;
  counterparty: string | null;
};

export const TX_TYPE_FILTERS = [
  { value: "ALL", label: "All types" },
  { value: "CREDIT", label: "Credit (money in)" },
  { value: "DEBIT", label: "Debit (money out)" },
  { value: "TRANSFER", label: "Transfers" },
  { value: "BILL_PAYMENT", label: "Bill payments" },
  { value: "ADJUSTMENT", label: "Adjustments" },
] as const;

export const ADMIN_TX_TYPE_FILTERS = [
  { value: "ALL", label: "All types" },
  { value: "TRANSFER_DEBIT", label: "Transfer" },
  { value: "REVERSAL", label: "Reversal" },
  { value: "BILL_PAYMENT", label: "Bill payment" },
  { value: "ADJUSTMENT", label: "Adjustment" },
] as const;

export const ADMIN_TX_STATUS_FILTERS = [
  { value: "ALL", label: "All statuses" },
  { value: "POSTED", label: "Posted" },
  { value: "FAILED", label: "Failed" },
  { value: "REVERSED", label: "Reversed" },
] as const;

export function categoryOf(rawType: string): TxCategory {
  if (rawType === "BILL_PAYMENT") return "BILL_PAYMENT";
  if (rawType.startsWith("TRANSFER") || rawType === "REVERSAL") return "TRANSFER";
  return "ADJUSTMENT";
}

export function txKindLabel(rawType: string, ownTransfer = false): string {
  if (rawType === "REVERSAL") return "Transfer reversal";
  if (ownTransfer) return "Own account transfer";
  const c = categoryOf(rawType);
  return c === "TRANSFER" ? "Transfer" : c === "BILL_PAYMENT" ? "Bill payment" : "Adjustment";
}

export function parseDateOnly(value: string | undefined | null, endOfDay = false): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseAmountInput(value: string | undefined | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100);
}

export type TransactionQuery = {
  from?: Date;
  to?: Date;
  minPaisa?: number;
  maxPaisa?: number;
  type?: string;
  q?: string;
  limit?: number;
};

export async function getUserTransactions(userId: string, opts: TransactionQuery = {}): Promise<TxView[]> {
  const accounts = await prisma.cbsAccount.findMany({ where: { userId }, select: { id: true } });
  const ids = accounts.map((a) => a.id);
  if (ids.length === 0) return [];

  const where: Prisma.CbsTransactionWhereInput = {
    OR: [{ fromAccountId: { in: ids } }, { toAccountId: { in: ids } }],
  };
  if (opts.from || opts.to) {
    where.createdAt = {
      ...(opts.from ? { gte: opts.from } : {}),
      ...(opts.to ? { lte: opts.to } : {}),
    };
  }
  if (opts.minPaisa !== undefined || opts.maxPaisa !== undefined) {
    where.amount = {
      ...(opts.minPaisa !== undefined ? { gte: opts.minPaisa } : {}),
      ...(opts.maxPaisa !== undefined ? { lte: opts.maxPaisa } : {}),
    };
  }

  const rows = await prisma.cbsTransaction.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 500,
    include: {
      fromAccount: { select: { accountNumber: true } },
      toAccount: { select: { accountNumber: true } },
    },
  });

  const idSet = new Set(ids);
  const typeFilter = (opts.type || "ALL").toUpperCase();
  const q = (opts.q || "").trim().toLowerCase();
  const out: TxView[] = [];

  for (const r of rows) {
    const fromMine = r.fromAccountId ? idSet.has(r.fromAccountId) : false;
    const toMine = r.toAccountId ? idSet.has(r.toAccountId) : false;
    if (!fromMine && !toMine) continue;

    const ownTransfer = fromMine && toMine;
    const direction: TxDirection = fromMine ? "DEBIT" : "CREDIT";
    const category = categoryOf(r.type);
    const fromNo = r.fromAccount?.accountNumber ?? null;
    const toNo = r.toAccount?.accountNumber ?? null;

    if (typeFilter !== "ALL") {
      const known = TX_TYPE_FILTERS.some((f) => f.value === typeFilter);
      if (!known) continue;
      if (typeFilter === "CREDIT" && direction !== "CREDIT") continue;
      if (typeFilter === "DEBIT" && direction !== "DEBIT") continue;
      if (typeFilter === "TRANSFER" && category !== "TRANSFER") continue;
      if (typeFilter === "BILL_PAYMENT" && category !== "BILL_PAYMENT") continue;
      if (typeFilter === "ADJUSTMENT" && category !== "ADJUSTMENT") continue;
    }

    if (q) {
      const hay = `${r.reference} ${r.description ?? ""} ${fromNo ?? ""} ${toNo ?? ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    out.push({
      reference: r.reference,
      rawType: r.type,
      category,
      direction,
      ownTransfer,
      amount: r.amount,
      status: r.status,
      description: r.description ?? "",
      createdAt: r.createdAt,
      fromAccountNumber: fromNo,
      toAccountNumber: toNo,
      accountNumber: (fromMine ? fromNo : toNo) ?? "",
      counterparty: fromMine ? toNo : fromNo,
    });
  }

  return out;
}

export async function getAccountTransactions(
  accountId: string,
  opts: { from?: Date; to?: Date; limit?: number; ascending?: boolean } = {},
): Promise<AccountTxView[]> {
  const where: Prisma.CbsTransactionWhereInput = {
    OR: [{ fromAccountId: accountId }, { toAccountId: accountId }],
  };
  if (opts.from || opts.to) {
    where.createdAt = {
      ...(opts.from ? { gte: opts.from } : {}),
      ...(opts.to ? { lte: opts.to } : {}),
    };
  }

  const rows = await prisma.cbsTransaction.findMany({
    where,
    orderBy: { createdAt: opts.ascending ? "asc" : "desc" },
    take: opts.limit,
    include: {
      fromAccount: { select: { accountNumber: true } },
      toAccount: { select: { accountNumber: true } },
    },
  });

  return rows.map((r) => {
    const isDebit = r.fromAccountId === accountId;
    return {
      reference: r.reference,
      rawType: r.type,
      category: categoryOf(r.type),
      direction: isDebit ? "DEBIT" : "CREDIT",
      amount: r.amount,
      status: r.status,
      description: r.description ?? "",
      createdAt: r.createdAt,
      counterparty: isDebit
        ? (r.toAccount?.accountNumber ?? null)
        : (r.fromAccount?.accountNumber ?? null),
    };
  });
}

export function formatPkrPlain(paisa: number): string {
  return `PKR ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paisa / 100)}`;
}

export function formatDateTimePkt(value: Date | string): string {
  return new Date(value)
    .toLocaleString("en-GB", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(",", "");
}

export function formatDateOnlyPkt(value: Date | string): string {
  return new Date(value).toLocaleDateString("en-GB", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function toCsv(rows: (string | number)[][]): string {
  const escapeCell = (value: string | number) => {
    let s = String(value);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return "\uFEFF" + rows.map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
