import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { createOtp } from "@/lib/otp";
import { resolveTransferRecipient } from "@/lib/transfer-recipient";
import { isDemoMode } from "@/lib/demo-mode";
import { formatPkrAmount, getTransferLimitSummary, PER_TRANSFER_LIMIT_PAISA } from "@/lib/transfer-limits";
import { otpDeliveryAddress, sendTransferOtpEmail } from "@/lib/otp-mail";
import { z } from "zod";
import crypto from "crypto";

const schema = z.object({
  fromAccountId: z.string().min(1),
  toAccountNumber: z.string().min(8),
  amount: z.number().positive(),
  note: z.string().max(100).optional(),
  idempotencyKey: z.string().min(8).max(100),
});

function transferMetaHash(payload: { fromAccountId: string; toAccountNumber: string; amountPaisa: number; idempotencyKey: string }) {
  // Must stay identical to the hash recomputed in the confirm route.
  return crypto.createHash("sha256").update(`${payload.fromAccountId}|${payload.toAccountNumber}|${payload.amountPaisa}|${payload.idempotencyKey}`).digest("hex");
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const items = await prisma.transferRequest.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "CUSTOMER") return NextResponse.json({ error: "Only customers can transfer funds." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid transfer request. Enter a source account, destination account or phone, and a positive amount." }, { status: 400 });
  const body = parsed.data;
  const amountPaisa = Math.round(body.amount * 100);
  if (amountPaisa <= 0) return NextResponse.json({ error: "Invalid amount." }, { status: 400 });
  if (amountPaisa > PER_TRANSFER_LIMIT_PAISA) {
    return NextResponse.json(
      { error: `Amount exceeds the per-transaction limit of ${formatPkrAmount(PER_TRANSFER_LIMIT_PAISA)}.`, code: "PER_TRANSFER_LIMIT_EXCEEDED" },
      { status: 400 },
    );
  }

  // Idempotency: return existing request for same key
  const existing = await prisma.transferRequest.findUnique({ where: { userId_idempotencyKey: { userId: user.id, idempotencyKey: body.idempotencyKey } } });
  if (existing) {
    return NextResponse.json({ transfer: existing, idempotent: true, message: "Existing transfer request returned for this idempotency key." });
  }

  const from = await prisma.cbsAccount.findUnique({ where: { id: body.fromAccountId } });
  if (!from || from.userId !== user.id) return NextResponse.json({ error: "Source account not found." }, { status: 404 });
  if (from.status !== "ACTIVE") return NextResponse.json({ error: "Source account is not active." }, { status: 400 });

  // Destination can be a typed account number or a registered phone number.
  // The account holder's real name is stored on the transfer for verification.
  const lookup = await resolveTransferRecipient(body.toAccountNumber, { id: user.id, fullName: user.fullName });
  if (lookup.error || lookup.matches.length === 0) {
    return NextResponse.json({ error: lookup.error || "Destination account was not found." }, { status: lookup.status || 404 });
  }
  const recipient = lookup.matches[0];
  const toAcct = await prisma.cbsAccount.findUnique({ where: { accountNumber: recipient.accountNumber } });
  if (!toAcct) return NextResponse.json({ error: "Destination account was not found." }, { status: 404 });
  if (toAcct.id === from.id) return NextResponse.json({ error: "Source and destination accounts cannot be the same." }, { status: 400 });
  if (from.availableBalance < amountPaisa) return NextResponse.json({ error: "Insufficient available balance (per CBS)." }, { status: 400 });

  // Daily limit check (re-checked again at OTP confirmation).
  const limitsBefore = await getTransferLimitSummary(user.id);
  if (amountPaisa > limitsBefore.remainingPaisa) {
    return NextResponse.json(
      {
        error: `Daily transfer limit exceeded. Your daily limit is ${formatPkrAmount(limitsBefore.dailyLimitPaisa)} and only ${formatPkrAmount(limitsBefore.remainingPaisa)} is available today (resets at midnight PKT).`,
        code: "DAILY_LIMIT_EXCEEDED",
        limits: limitsBefore,
      },
      { status: 400 },
    );
  }

  const toTitle = recipient.accountTitle;
  const transfer = await prisma.transferRequest.create({
    data: {
      idempotencyKey: body.idempotencyKey,
      userId: user.id,
      fromAccountId: from.id,
      toAccountNumber: toAcct.accountNumber,
      toAccountTitle: toTitle,
      amount: amountPaisa,
      currency: "PKR",
      note: body.note || null,
      status: "OTP_PENDING",
    },
  });
  await prisma.transferStatusHistory.create({ data: { transferId: transfer.id, fromStatus: null, toStatus: "CREATED", note: "Transfer request created" } });
  await prisma.transferStatusHistory.create({ data: { transferId: transfer.id, fromStatus: "CREATED", toStatus: "OTP_PENDING", note: "OTP issued for transfer authorization" } });

  const meta = transferMetaHash({ fromAccountId: from.id, toAccountNumber: toAcct.accountNumber, amountPaisa, idempotencyKey: body.idempotencyKey });
  const otp = await createOtp(user.id, "TRANSFER", { transferId: transfer.id, meta });

  const demo = isDemoMode();
  let otpSentByEmail = false;

  if (!demo) {
    // Secure mode: the OTP is never returned to the browser or stored in notifications.
    // It is emailed to the customer's address (or DEMO_OTP_INBOX for seeded @dbs.pk demo users).
    const to = otpDeliveryAddress(user.email);
    const mail = to
      ? await sendTransferOtpEmail({
          to,
          code: otp.code,
          fullName: user.fullName,
          amountPaisa,
          fromAccountNumber: from.accountNumber,
          toAccountTitle: toTitle,
          toAccountNumber: toAcct.accountNumber,
          expiresMinutes: 5,
        })
      : { ok: false as const, error: "No deliverable email address is available for this account." };
    if (!mail.ok) {
      const reason = "OTP delivery failed";
      await prisma.transferRequest.update({ where: { id: transfer.id }, data: { status: "FAILED", failureReason: reason } });
      await prisma.transferStatusHistory.create({ data: { transferId: transfer.id, fromStatus: "OTP_PENDING", toStatus: "FAILED", note: `OTP could not be delivered: ${mail.error}` } });
      await prisma.otpCode.update({ where: { id: otp.otpId }, data: { consumedAt: new Date() } });
      await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_OTP_DELIVERY_FAILED", entityType: "TransferRequest", entityId: transfer.id, details: { error: mail.error } });
      return NextResponse.json({ error: `Could not send the transfer OTP by email. ${mail.error}` }, { status: 502 });
    }
    otpSentByEmail = true;
  }

  await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_INITIATED", entityType: "TransferRequest", entityId: transfer.id, details: { from: from.accountNumber, to: toAcct.accountNumber, amountPaisa, idempotencyKey: body.idempotencyKey, otpDelivery: demo ? "DEMO" : "EMAIL" } });
  if (demo) {
    await notify(user.id, "TRANSFER_OTP", "Transfer OTP (Demo)", `Your OTP for transfer of PKR ${(amountPaisa / 100).toFixed(2)} from account ${from.accountNumber} to ${toTitle} (${toAcct.accountNumber}) is ${otp.code}. It expires in 5 minutes. (Demo: no real SMS sent.)`);
  } else {
    await notify(user.id, "TRANSFER_OTP", "Transfer authorization code sent", `A 6-digit transfer authorization code was emailed to you for the transfer of PKR ${(amountPaisa / 100).toFixed(2)} from account ${from.accountNumber} to ${toTitle} (${toAcct.accountNumber}). It expires in 5 minutes. Never share this code with anyone.`);
  }

  const limits = await getTransferLimitSummary(user.id);
  return NextResponse.json({
    transfer,
    // Demo-only shortcut for classroom demonstrations without an SMS/email gateway.
    ...(demo ? { demoOtp: otp.code } : {}),
    otpMode: demo ? "DEMO" : "EMAIL",
    otpSentByEmail,
    otpExpiresAt: otp.expiresAt,
    limits,
    message: demo ? "OTP generated. Enter OTP to authorize this transfer." : "A 6-digit transfer authorization code has been sent to your registered email.",
  });
}
