import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!["ADMIN", "OPERATIONS"].includes(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const status = new URL(req.url).searchParams.get("status") || "ALL";
  const where = status === "ALL" ? {} : { status };
  const items = await prisma.transactionDispute.findMany({
    where,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      transaction: {
        include: {
          fromAccount: { select: { accountNumber: true } },
          toAccount: { select: { accountNumber: true } },
        },
      },
      user: { select: { id: true, fullName: true, email: true } },
      resolvedBy: { select: { id: true, fullName: true } },
    },
  });
  return NextResponse.json({ items });
}
