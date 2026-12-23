import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { z } from "zod";

const schema = z.object({
  reason: z.string().trim().min(5, "Please describe the issue in at least 5 characters.").max(500),
});

export async function POST(req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { reference } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Please describe the issue." }, { status: 400 });
  }

  const txn = await prisma.cbsTransaction.findUnique({
    where: { reference },
    include: {
      fromAccount: { select: { accountNumber: true, userId: true } },
      toAccount: { select: { accountNumber: true, userId: true } },
    },
  });
  if (!txn) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });

  const fromMine = txn.fromAccount?.userId === user.id;
  const toMine = txn.toAccount?.userId === user.id;
  if (!fromMine && !toMine) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });

  if (txn.type !== "TRANSFER_DEBIT") {
    return NextResponse.json({ error: "Only same-bank transfers can be disputed through this form. Contact support for other transactions." }, { status: 400 });
  }
  if (txn.status === "REVERSED") {
    return NextResponse.json({ error: "This transaction has already been reversed, so a new dispute is not needed." }, { status: 400 });
  }
  if (txn.status !== "POSTED") {
    return NextResponse.json({ error: "Only posted transactions can be disputed." }, { status: 400 });
  }
  if (fromMine && toMine) {
    return NextResponse.json({ error: "Transfers between your own accounts cannot be disputed." }, { status: 400 });
  }

  const existing = await prisma.transactionDispute.findFirst({
    where: { transactionRef: reference, userId: user.id, status: "OPEN" },
  });
  if (existing) {
    return NextResponse.json({ error: "You already have an open dispute for this transaction. Our operations team will review it.", code: "DISPUTE_EXISTS", dispute: existing }, { status: 409 });
  }

  const dispute = await prisma.transactionDispute.create({
    data: { transactionRef: reference, userId: user.id, reason: parsed.data.reason, status: "OPEN" },
  });

  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "DISPUTE_OPENED",
    entityType: "TransactionDispute",
    entityId: dispute.id,
    details: { transactionRef: reference, reason: parsed.data.reason },
  });
  await notify(
    user.id,
    "DISPUTE",
    "Dispute submitted",
    `We received your dispute for transaction ${reference}. Operations will review it and you will be notified once a decision is made. Reference: ${dispute.id}.`,
  );

  return NextResponse.json({
    dispute,
    message: "Dispute submitted. Operations will review the transaction and notify you of the outcome.",
  }, { status: 201 });
}
