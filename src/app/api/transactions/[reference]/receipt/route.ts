import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { txKindLabel, type TxDirection } from "@/lib/transactions";
import { buildReceiptPdf } from "@/lib/statements";

export async function GET(_req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { reference } = await params;
  const txn = await prisma.cbsTransaction.findUnique({
    where: { reference },
    include: {
      fromAccount: { select: { accountNumber: true, userId: true } },
      toAccount: { select: { accountNumber: true, userId: true } },
    },
  });
  if (!txn) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });

  const involved = txn.fromAccount?.userId === user.id || txn.toAccount?.userId === user.id;
  const isStaff = user.role === "ADMIN" || user.role === "OPERATIONS";
  if (!isStaff && !involved) {
    return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  }

  let direction: TxDirection | null = null;
  let ownTransfer = false;
  if (txn.fromAccount?.userId === user.id && txn.toAccount?.userId === user.id) {
    ownTransfer = true;
  } else if (txn.fromAccount?.userId === user.id) {
    direction = "DEBIT";
  } else if (txn.toAccount?.userId === user.id) {
    direction = "CREDIT";
  }

  const pdf = buildReceiptPdf({
    reference: txn.reference,
    date: txn.createdAt,
    typeLabel: txKindLabel(txn.type, ownTransfer),
    status: txn.status,
    amount: txn.amount,
    direction,
    fromAccount: txn.fromAccount?.accountNumber ?? null,
    toAccount: txn.toAccount?.accountNumber ?? null,
    description: txn.description,
    customerName: involved ? user.fullName : null,
  });

  const safeName = txn.reference.replace(/[^A-Za-z0-9_-]/g, "");
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="receipt-${safeName}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
