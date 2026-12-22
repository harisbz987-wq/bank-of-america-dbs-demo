import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { findTransferRecipients } from "@/lib/transfer-recipient";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "CUSTOMER") return NextResponse.json({ error: "Only customers can transfer funds." }, { status: 403 });

  const q = new URL(req.url).searchParams.get("q") || "";
  const result = await findTransferRecipients(q, { id: user.id, fullName: user.fullName });
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 400 });
  return NextResponse.json({ matches: result.matches });
}
