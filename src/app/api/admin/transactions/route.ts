import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  ADMIN_TX_EXPORT_LIMIT,
  ADMIN_TX_PAGE_LIMIT,
  adminTxQueryString,
  buildAdminTxWhere,
  parseAdminTxFilters,
} from "@/lib/admin-transactions";
import { formatDateTimePkt, toCsv, txKindLabel } from "@/lib/transactions";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!["ADMIN", "OPERATIONS"].includes(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const filters = parseAdminTxFilters(sp);
  const where = buildAdminTxWhere(filters);
  const format = (sp.get("format") || "").toLowerCase();

  if (format === "csv") {
    const rows = await prisma.cbsTransaction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: ADMIN_TX_EXPORT_LIMIT,
      include: {
        fromAccount: { select: { accountNumber: true } },
        toAccount: { select: { accountNumber: true } },
      },
    });
    const csvRows: (string | number)[][] = [
      ["Bank of America - Transaction Monitoring Export (Demo)"],
      ["Generated at (PKT)", formatDateTimePkt(new Date())],
      ["Filters", adminTxQueryString(filters) || "none"],
      ["Rows", rows.length],
      [],
      ["Date & time (PKT)", "Transaction ID", "Type", "From account", "To account", "Amount (PKR)", "Currency", "Status", "Description"],
      ...rows.map((r) => [
        formatDateTimePkt(r.createdAt),
        r.reference,
        txKindLabel(r.type),
        r.fromAccount?.accountNumber ?? "",
        r.toAccount?.accountNumber ?? "",
        (r.amount / 100).toFixed(2),
        r.currency,
        r.status,
        r.description ?? "",
      ]),
    ];
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return new Response(toCsv(csvRows), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="transactions-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const items = await prisma.cbsTransaction.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: ADMIN_TX_PAGE_LIMIT,
    include: {
      fromAccount: { select: { accountNumber: true } },
      toAccount: { select: { accountNumber: true } },
      disputes: { select: { id: true, status: true }, orderBy: { createdAt: "desc" } },
    },
  });
  return NextResponse.json({ items, filters, limit: ADMIN_TX_PAGE_LIMIT });
}
