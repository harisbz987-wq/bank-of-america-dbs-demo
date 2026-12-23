import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { verifyOtp } from "@/lib/otp";
import { cbsPostTransfer } from "@/lib/cbs";
import { formatPkrAmount, getTransferLimitSummary } from "@/lib/transfer-limits";
import { sendTransferEmails } from "@/lib/transfer-mail";
import { z } from "zod";
import crypto from "crypto";

const schema = z.object({ otp: z.string().length(6) });

function transferMetaHash(t: { fromAccountId: string; toAccountNumber: string; amountPaisa: number; idempotencyKey: string }) {
  return crypto.createHash("sha256").update(`${t.fromAccountId}|${t.toAccountNumber}|${t.amountPaisa}|${t.idempotencyKey}`).digest("hex");
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = schema.parse(await req.json());

  const transfer = await prisma.transferRequest.findUnique({ where: { id } });
  if (!transfer || transfer.userId !== user.id) return NextResponse.json({ error: "Transfer not found." }, { status: 404 });
  if (transfer.status === "COMPLETED") return NextResponse.json({ transfer, message: "Transfer already completed." });
  if (transfer.status !== "OTP_PENDING") return NextResponse.json({ error: `Transfer cannot be confirmed in status ${transfer.status}.` }, { status: 400 });

  // Re-check the daily limit before authorizing (another transfer may have completed while this OTP was pending).
  const limits = await getTransferLimitSummary(user.id);
  if (limits.usedPaisa + transfer.amount > limits.dailyLimitPaisa) {
    const updated = await prisma.transferRequest.update({ where: { id }, data: { status: "FAILED", failureReason: "Daily transfer limit exceeded" } });
    await prisma.transferStatusHistory.create({ data: { transferId: id, fromStatus: "OTP_PENDING", toStatus: "FAILED", note: "Daily transfer limit exceeded before authorization" } });
    await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_FAILED", entityType: "TransferRequest", entityId: id, details: { reason: "DAILY_LIMIT_EXCEEDED", amountPaisa: transfer.amount } });
    return NextResponse.json(
      { error: `Daily transfer limit exceeded. Your daily limit is ${formatPkrAmount(limits.dailyLimitPaisa)} and only ${formatPkrAmount(limits.remainingPaisa)} is available today.`, code: "DAILY_LIMIT_EXCEEDED", transfer: updated, limits },
      { status: 400 },
    );
  }

  const meta = transferMetaHash({ fromAccountId: transfer.fromAccountId, toAccountNumber: transfer.toAccountNumber, amountPaisa: transfer.amount, idempotencyKey: transfer.idempotencyKey });
  const otpResult = await verifyOtp(user.id, "TRANSFER", body.otp, JSON.stringify({ transferId: transfer.id, meta }));
  if (!otpResult.ok) {
    await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_OTP_FAILED", entityType: "TransferRequest", entityId: transfer.id, details: { reason: otpResult.reason } });
    return NextResponse.json({ error: `OTP verification failed: ${otpResult.reason}` }, { status: 400 });
  }

  await prisma.transferRequest.update({ where: { id }, data: { status: "AUTHORIZED", otpVerifiedAt: new Date() } });
  await prisma.transferStatusHistory.create({ data: { transferId: id, fromStatus: "OTP_PENDING", toStatus: "AUTHORIZED", note: "OTP verified; customer authorized transfer" } });

  await prisma.transferRequest.update({ where: { id }, data: { status: "SUBMITTED_TO_CBS", submittedAt: new Date() } });
  await prisma.transferStatusHistory.create({ data: { transferId: id, fromStatus: "AUTHORIZED", toStatus: "SUBMITTED_TO_CBS", note: "Submitted to mock CBS" } });

  const fromAcct = await prisma.cbsAccount.findUnique({ where: { id: transfer.fromAccountId } });
  if (!fromAcct) {
    const updated = await prisma.transferRequest.update({ where: { id }, data: { status: "FAILED", failureReason: "Source account not found" } });
    return NextResponse.json({ error: "Source account not found", transfer: updated }, { status: 400 });
  }

  const toAcct = await prisma.cbsAccount.findUnique({ where: { accountNumber: transfer.toAccountNumber } });
  const isOwnAccount = Boolean(toAcct && toAcct.userId === user.id);

  const result = await cbsPostTransfer({
    fromAccountNumber: fromAcct.accountNumber,
    toAccountNumber: transfer.toAccountNumber,
    amountPaisa: transfer.amount,
    description: transfer.note || (isOwnAccount ? "Transfer between own accounts" : "Same-bank transfer"),
  });

  const amountText = `Rs ${(transfer.amount / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (!result.ok) {
    const reason = result.reason;
    const updated = await prisma.transferRequest.update({ where: { id }, data: { status: "FAILED", failureReason: reason } });
    await prisma.transferStatusHistory.create({ data: { transferId: id, fromStatus: "SUBMITTED_TO_CBS", toStatus: "FAILED", note: `CBS error: ${reason}` } });
    await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_FAILED", entityType: "TransferRequest", entityId: id, details: { reason } });
    await notify(user.id, "TRANSFER", "Transfer failed", `Your transfer of ${amountText} from account ${fromAcct.accountNumber} to ${transfer.toAccountTitle} (${transfer.toAccountNumber}) failed: ${reason}.`);
    return NextResponse.json({ error: `Transfer failed: ${reason}`, transfer: updated }, { status: 400 });
  }

  const updated = await prisma.transferRequest.update({
    where: { id },
    data: { status: "COMPLETED", cbsTransactionId: result.reference, completedAt: new Date(), failureReason: null },
  });
  await prisma.transferStatusHistory.create({ data: { transferId: id, fromStatus: "SUBMITTED_TO_CBS", toStatus: "COMPLETED", note: `CBS posted (${result.reference})` } });
  await audit({ actorId: user.id, actorRole: user.role, action: "TRANSFER_COMPLETED", entityType: "TransferRequest", entityId: id, details: { cbsRef: result.reference, amountPaisa: transfer.amount } });
  const recipientUserId = toAcct?.userId && toAcct.userId !== user.id ? toAcct.userId : null;
  const recipientUser = recipientUserId
    ? await prisma.user.findUnique({ where: { id: recipientUserId }, select: { email: true } })
    : null;
  if (recipientUserId) {
    await notify(user.id, "TRANSFER", "Transfer successful", `You sent ${amountText} from account ${fromAcct.accountNumber} to ${transfer.toAccountTitle} (${transfer.toAccountNumber}). Reference: ${result.reference}.`);
    await notify(recipientUserId, "TRANSFER_RECEIVED", "Funds received", `${user.fullName} sent ${amountText} to your account ${transfer.toAccountNumber} from account ${fromAcct.accountNumber}. Reference: ${result.reference}.`);
  } else {
    await notify(user.id, "TRANSFER", "Transfer successful", `You transferred ${amountText} from account ${fromAcct.accountNumber} to your account ${transfer.toAccountNumber}. Reference: ${result.reference}.`);
  }

  // Transactional email notifications (no-op in demo mode or when email is not configured).
  await sendTransferEmails({
    kind: "COMPLETED",
    reference: result.reference,
    amountPaisa: transfer.amount,
    fromAccountNumber: fromAcct.accountNumber,
    toAccountNumber: transfer.toAccountNumber,
    toAccountTitle: transfer.toAccountTitle,
    senderName: user.fullName,
    senderEmail: user.email,
    recipientEmail: recipientUser?.email ?? null,
    note: transfer.note,
  });

  const message = recipientUserId
    ? `Transfer completed successfully. ${amountText} sent to ${transfer.toAccountTitle} (${transfer.toAccountNumber}).`
    : `Transfer completed successfully. ${amountText} transferred to your account ${transfer.toAccountNumber}.`;
  const limitsAfter = await getTransferLimitSummary(user.id);
  return NextResponse.json({ transfer: updated, cbsReference: result.reference, fromAccountNumber: fromAcct.accountNumber, limits: limitsAfter, message });
}
