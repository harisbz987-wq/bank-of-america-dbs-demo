import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getTransferLimitSummary } from "@/lib/transfer-limits";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "CUSTOMER") return NextResponse.json({ error: "Only customers can transfer funds." }, { status: 403 });
  const limits = await getTransferLimitSummary(user.id);
  return NextResponse.json(limits, { headers: { "Cache-Control": "no-store" } });
}
