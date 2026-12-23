import type { Prisma } from "@prisma/client";
import {
  ADMIN_TX_STATUS_FILTERS,
  ADMIN_TX_TYPE_FILTERS,
  parseAmountInput,
  parseDateOnly,
} from "./transactions";

export type AdminTxFilters = {
  q: string;
  type: string;
  status: string;
  from: string;
  to: string;
  min: string;
  max: string;
};

type ParamsLike = URLSearchParams | Record<string, string | string[] | undefined>;

export const ADMIN_TX_EXPORT_LIMIT = 5000;
export const ADMIN_TX_PAGE_LIMIT = 200;

function val(sp: ParamsLike, key: string): string {
  if (sp instanceof URLSearchParams) return (sp.get(key) || "").trim();
  const v = sp[key];
  return typeof v === "string" ? v.trim() : "";
}

function isDateOnly(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());
}

function isAmount(value: string) {
  return /^\d+(\.\d{1,2})?$/.test(value);
}

export function parseAdminTxFilters(sp: ParamsLike): AdminTxFilters {
  const q = val(sp, "q").slice(0, 100);
  const typeRaw = val(sp, "type") || "ALL";
  const type = ADMIN_TX_TYPE_FILTERS.some((f) => f.value === typeRaw) ? typeRaw : "ALL";
  const statusRaw = val(sp, "status") || "ALL";
  const status = ADMIN_TX_STATUS_FILTERS.some((f) => f.value === statusRaw) ? statusRaw : "ALL";
  const fromRaw = val(sp, "from");
  const toRaw = val(sp, "to");
  const minRaw = val(sp, "min");
  const maxRaw = val(sp, "max");
  return {
    q,
    type,
    status,
    from: isDateOnly(fromRaw) ? fromRaw : "",
    to: isDateOnly(toRaw) ? toRaw : "",
    min: isAmount(minRaw) ? minRaw : "",
    max: isAmount(maxRaw) ? maxRaw : "",
  };
}

export function buildAdminTxWhere(f: AdminTxFilters): Prisma.CbsTransactionWhereInput {
  const where: Prisma.CbsTransactionWhereInput = {};
  if (f.type !== "ALL") where.type = f.type;
  if (f.status !== "ALL") where.status = f.status;
  if (f.q) {
    where.OR = [
      { reference: { contains: f.q } },
      { description: { contains: f.q } },
      { fromAccount: { is: { accountNumber: { contains: f.q } } } },
      { toAccount: { is: { accountNumber: { contains: f.q } } } },
    ];
  }
  const fromDate = parseDateOnly(f.from);
  const toDate = parseDateOnly(f.to, true);
  if (fromDate || toDate) {
    where.createdAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
  }
  const minPaisa = parseAmountInput(f.min);
  const maxPaisa = parseAmountInput(f.max);
  if (minPaisa !== undefined || maxPaisa !== undefined) {
    where.amount = {
      ...(minPaisa !== undefined ? { gte: minPaisa } : {}),
      ...(maxPaisa !== undefined ? { lte: maxPaisa } : {}),
    };
  }
  return where;
}

export function adminTxQueryString(f: AdminTxFilters): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.type !== "ALL") p.set("type", f.type);
  if (f.status !== "ALL") p.set("status", f.status);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.min) p.set("min", f.min);
  if (f.max) p.set("max", f.max);
  return p.toString();
}
