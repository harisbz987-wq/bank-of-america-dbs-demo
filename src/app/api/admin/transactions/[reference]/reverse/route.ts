import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { reverseTransferTransaction } from "@/lib/reversal";
import { z } from "zod";

const schema = z.object({
  reason: z.string().trim().min(3, "Enter a reason for the reversal (at least 3 characters).").max(500),
});

export async function POST(req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!["ADMIN", "OPERATIONS"].includes(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { reference } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Enter a reason for the reversal." }, { status: 400 });
  }

  const result = await reverseTransferTransaction({ reference, reason: parsed.data.reason, actor: user });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    reversalReference: result.reversalReference,
    transferId: result.transferId,
    message: `Transfer reversed. Funds returned to ${result.fromAccountNumber}; reversal reference ${result.reversalReference}.`,
  });
}
