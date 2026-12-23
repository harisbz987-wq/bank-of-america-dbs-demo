import { prisma } from "./prisma";
import { audit } from "./audit";
import { notify } from "./notify";
import { formatPkrAmount } from "./transfer-limits";
import { sendTransferEmails } from "./transfer-mail";

export type ReversalActor = { id: string; role: string; fullName: string };

export type ReverseTransferResult =
  | { ok: true; reversalReference: string; transferId: string | null; amountPaisa: number; fromAccountNumber: string; toAccountNumber: string }
  | { ok: false; error: string; status: number };

class ReversalError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Reverses one posted same-bank transfer: checks the recipient has enough available
// balance, moves the funds back, marks the original transaction REVERSED, posts a
// counter REVERSAL ledger entry, updates the transfer request and notifies both sides.
export async function reverseTransferTransaction(opts: { reference: string; reason: string; actor: ReversalActor }): Promise<ReverseTransferResult> {
  const reason = opts.reason.trim();
  if (reason.length < 3) return { ok: false, error: "Enter a reason for the reversal (at least 3 characters).", status: 400 };

  const txn = await prisma.cbsTransaction.findUnique({
    where: { reference: opts.reference },
    include: {
      fromAccount: { select: { id: true, accountNumber: true, availableBalance: true, balance: true, userId: true, status: true } },
      toAccount: { select: { id: true, accountNumber: true, availableBalance: true, balance: true, userId: true, status: true } },
    },
  });
  if (!txn) return { ok: false, error: "Transaction not found.", status: 404 };
  if (txn.type !== "TRANSFER_DEBIT") return { ok: false, error: "Only posted same-bank transfers can be reversed.", status: 400 };
  if (txn.status !== "POSTED") return { ok: false, error: `This transaction cannot be reversed because it is already ${txn.status.toLowerCase()}.`, status: 400 };
  if (!txn.fromAccount || !txn.toAccount) return { ok: false, error: "This transaction is missing an account leg and cannot be reversed.", status: 400 };

  const fromAcct = txn.fromAccount;
  const toAcct = txn.toAccount;

  if (toAcct.availableBalance < txn.amount) {
    return {
      ok: false,
      error: `Recipient account ${toAcct.accountNumber} has insufficient available funds (${formatPkrAmount(toAcct.availableBalance)}) to reverse ${formatPkrAmount(txn.amount)}.`,
      status: 400,
    };
  }

  let reversalReference = "";
  let transferId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const fresh = await tx.cbsTransaction.findUnique({ where: { id: txn.id } });
      if (!fresh || fresh.status !== "POSTED") throw new ReversalError("This transaction has already been reversed or is no longer posted.", 409);

      const recipient = await tx.cbsAccount.findUnique({ where: { id: toAcct.id } });
      const sender = await tx.cbsAccount.findUnique({ where: { id: fromAcct.id } });
      if (!recipient || !sender) throw new ReversalError("Accounts linked to this transaction no longer exist.", 400);
      if (recipient.availableBalance < fresh.amount || recipient.balance < fresh.amount) {
        throw new ReversalError("Insufficient funds in the recipient account to reverse this transfer.", 400);
      }

      // Move the funds back: debit the recipient, credit the original sender.
      await tx.cbsAccount.update({
        where: { id: recipient.id },
        data: { balance: { decrement: fresh.amount }, availableBalance: { decrement: fresh.amount } },
      });
      await tx.cbsAccount.update({
        where: { id: sender.id },
        data: { balance: { increment: fresh.amount }, availableBalance: { increment: fresh.amount } },
      });
      await tx.cbsTransaction.update({ where: { id: fresh.id }, data: { status: "REVERSED" } });

      let candidate = "";
      do {
        candidate = `REV-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`;
      } while (await tx.cbsTransaction.findUnique({ where: { reference: candidate } }));
      reversalReference = candidate;

      await tx.cbsTransaction.create({
        data: {
          reference: reversalReference,
          type: "REVERSAL",
          fromAccountId: recipient.id,
          toAccountId: sender.id,
          amount: fresh.amount,
          currency: fresh.currency,
          status: "POSTED",
          description: `Reversal of ${fresh.reference}: ${reason}`,
        },
      });

      const tr = await tx.transferRequest.findFirst({ where: { cbsTransactionId: fresh.reference } });
      if (tr) {
        transferId = tr.id;
        if (tr.status === "COMPLETED") {
          await tx.transferRequest.update({ where: { id: tr.id }, data: { status: "REVERSED" } });
          await tx.transferStatusHistory.create({
            data: {
              transferId: tr.id,
              fromStatus: "COMPLETED",
              toStatus: "REVERSED",
              note: `Reversed by ${opts.actor.role} (${opts.actor.fullName}): ${reason}`,
            },
          });
        }
      }
    });
  } catch (e) {
    if (e instanceof ReversalError) return { ok: false, error: e.message, status: e.status };
    console.error("Transfer reversal failed:", e);
    return { ok: false, error: "Reversal failed. Please try again.", status: 500 };
  }

  const senderUserId = fromAcct.userId;
  const recipientUserId = toAcct.userId;
  const amountText = formatPkrAmount(txn.amount);

  if (senderUserId) {
    const title = senderUserId === recipientUserId ? "Transfer reversed" : "Transfer reversed — funds returned";
    await notify(
      senderUserId,
      "TRANSFER_REVERSED",
      title,
      `Your transfer of ${amountText} from account ${fromAcct.accountNumber} to account ${toAcct.accountNumber} was reversed by bank operations. The amount is back in your available balance. Reason: ${reason}. Reversal reference: ${reversalReference}.`,
    );
  }
  if (recipientUserId && recipientUserId !== senderUserId) {
    await notify(
      recipientUserId,
      "TRANSFER_REVERSED",
      "Transfer reversed — amount debited",
      `An incoming transfer of ${amountText} from account ${fromAcct.accountNumber} to your account ${toAcct.accountNumber} was reversed by bank operations and debited from your available balance. Reason: ${reason}. Reversal reference: ${reversalReference}.`,
    );
  }

  const userIds = Array.from(new Set([senderUserId, recipientUserId].filter((v): v is string => Boolean(v))));
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } })
    : [];
  const emailById = new Map(users.map((u) => [u.id, u.email]));

  await audit({
    actorId: opts.actor.id,
    actorRole: opts.actor.role,
    action: "TRANSFER_REVERSED",
    entityType: "CbsTransaction",
    entityId: txn.reference,
    details: {
      originalReference: txn.reference,
      reversalReference,
      transferId,
      amountPaisa: txn.amount,
      fromAccount: fromAcct.accountNumber,
      toAccount: toAcct.accountNumber,
      reason,
    },
  });

  await sendTransferEmails({
    kind: "REVERSED",
    reference: txn.reference,
    amountPaisa: txn.amount,
    fromAccountNumber: fromAcct.accountNumber,
    toAccountNumber: toAcct.accountNumber,
    senderName: opts.actor.fullName,
    senderEmail: senderUserId ? emailById.get(senderUserId) ?? null : null,
    recipientEmail: recipientUserId ? emailById.get(recipientUserId) ?? null : null,
    reason,
  });

  return {
    ok: true,
    reversalReference,
    transferId,
    amountPaisa: txn.amount,
    fromAccountNumber: fromAcct.accountNumber,
    toAccountNumber: toAcct.accountNumber,
  };
}
