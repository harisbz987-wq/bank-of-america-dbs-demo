import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { reverseTransferTransaction } from "@/lib/reversal";
import { z } from "zod";

const schema = z.object({
  action: z.enum(["REVERSE", "REJECT"]),
  note: z.string().trim().max(500).optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!["ADMIN", "OPERATIONS"].includes(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid dispute action." }, { status: 400 });

  const dispute = await prisma.transactionDispute.findUnique({ where: { id } });
  if (!dispute) return NextResponse.json({ error: "Dispute not found." }, { status: 404 });
  if (dispute.status !== "OPEN") return NextResponse.json({ error: `This dispute is already ${dispute.status.toLowerCase()}.` }, { status: 400 });

  const note = (parsed.data.note || "").trim();

  if (parsed.data.action === "REVERSE") {
    const reason = note || dispute.reason;
    const result = await reverseTransferTransaction({ reference: dispute.transactionRef, reason: `Dispute ${dispute.id}: ${reason}`, actor: user });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    const updated = await prisma.transactionDispute.update({
      where: { id },
      data: { status: "RESOLVED", resolutionNote: note || "Transaction reversed after review.", resolvedById: user.id, resolvedAt: new Date() },
    });
    await audit({
      actorId: user.id,
      actorRole: user.role,
      action: "DISPUTE_RESOLVED",
      entityType: "TransactionDispute",
      entityId: id,
      details: { transactionRef: dispute.transactionRef, resolution: "REVERSAL", reversalReference: result.reversalReference, note },
    });
    await notify(
      dispute.userId,
      "DISPUTE",
      "Dispute resolved — transfer reversed",
      `Your dispute for transaction ${dispute.transactionRef} has been accepted. The transfer was reversed (reversal reference ${result.reversalReference}) and the funds have been returned to the sender's account.${note ? ` Note: ${note}` : ""}`,
    );
    return NextResponse.json({ dispute: updated, reversalReference: result.reversalReference, message: "Dispute resolved and transfer reversed." });
  }

  if (!note) return NextResponse.json({ error: "Enter a short resolution note explaining why the dispute is rejected." }, { status: 400 });
  const updated = await prisma.transactionDispute.update({
    where: { id },
    data: { status: "REJECTED", resolutionNote: note, resolvedById: user.id, resolvedAt: new Date() },
  });
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "DISPUTE_REJECTED",
    entityType: "TransactionDispute",
    entityId: id,
    details: { transactionRef: dispute.transactionRef, note },
  });
  await notify(
    dispute.userId,
    "DISPUTE",
    "Dispute closed",
    `After review, your dispute for transaction ${dispute.transactionRef} was not upheld. Note: ${note}. Reference: ${dispute.id}.`,
  );
  return NextResponse.json({ dispute: updated, message: "Dispute rejected and customer notified." });
}
