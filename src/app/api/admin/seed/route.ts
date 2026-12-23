import { NextResponse } from "next/server";
import crypto from "crypto";
import { seedDemoData } from "@/lib/seed";

// Seeding is idempotent, but it also rotates default privileged passwords in secure mode,
// so the endpoint is only callable by the container entrypoint / tests that know AUTH_SECRET.
function isAuthorized(req: Request) {
  const expected = process.env.AUTH_SECRET || "dev-secret";
  const provided = req.headers.get("x-seed-token") || "";
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const r = await seedDemoData();
  return NextResponse.json(r);
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
