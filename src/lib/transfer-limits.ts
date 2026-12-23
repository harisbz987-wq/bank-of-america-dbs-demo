import { prisma } from "./prisma";

export const PER_TRANSFER_LIMIT_PAISA = 200_000 * 100; // PKR 200,000
export const DEFAULT_DAILY_TRANSFER_LIMIT_PKR = 500_000;

// Transfers in these statuses count towards the customer's daily outgoing limit.
// OTP_PENDING and FAILED do not (not yet authorized / never posted); REVERSED frees the limit again.
export const DAILY_LIMIT_COUNTED_STATUSES = ["AUTHORIZED", "SUBMITTED_TO_CBS", "COMPLETED"];

export function dailyTransferLimitPaisa(): number {
  const raw = Number(process.env.DAILY_TRANSFER_LIMIT_PKR || DEFAULT_DAILY_TRANSFER_LIMIT_PKR);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_DAILY_TRANSFER_LIMIT_PKR * 100;
  return Math.round(raw * 100);
}

// Pakistan Standard Time is UTC+5 all year (no daylight saving).
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function startOfDayPkt(now: Date = new Date()): Date {
  const shifted = new Date(now.getTime() + PKT_OFFSET_MS);
  const startShifted = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(startShifted - PKT_OFFSET_MS);
}

export function formatPkrAmount(paisa: number): string {
  return `PKR ${new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paisa / 100)}`;
}

export async function getDailyTransferUsagePaisa(userId: string, now: Date = new Date()): Promise<number> {
  const agg = await prisma.transferRequest.aggregate({
    where: {
      userId,
      createdAt: { gte: startOfDayPkt(now) },
      status: { in: DAILY_LIMIT_COUNTED_STATUSES },
    },
    _sum: { amount: true },
  });
  return agg._sum.amount ?? 0;
}

export type TransferLimitSummary = {
  dailyLimitPaisa: number;
  dailyLimitPkr: number;
  usedPaisa: number;
  remainingPaisa: number;
  perTransferLimitPaisa: number;
  perTransferLimitPkr: number;
  currency: "PKR";
  resetsAt: string;
};

export async function getTransferLimitSummary(userId: string, now: Date = new Date()): Promise<TransferLimitSummary> {
  const dailyLimitPaisa = dailyTransferLimitPaisa();
  const usedPaisa = await getDailyTransferUsagePaisa(userId, now);
  const start = startOfDayPkt(now);
  const resetsAt = new Date(start.getTime() + 24 * 60 * 60 * 1000).toISOString();
  return {
    dailyLimitPaisa,
    dailyLimitPkr: dailyLimitPaisa / 100,
    usedPaisa,
    remainingPaisa: Math.max(0, dailyLimitPaisa - usedPaisa),
    perTransferLimitPaisa: PER_TRANSFER_LIMIT_PAISA,
    perTransferLimitPkr: PER_TRANSFER_LIMIT_PAISA / 100,
    currency: "PKR",
    resetsAt,
  };
}
