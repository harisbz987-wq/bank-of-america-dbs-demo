import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { issueEmailOtp } from "@/lib/email-verification";
import { isDemoMode } from "@/lib/demo-mode";
import { audit } from "@/lib/audit";
import { z } from "zod";

const schema = z.object({ email: z.string().email() });

// Lightweight in-memory abuse guard per client IP (the container is single-instance).
const ipHits = new Map<string, number[]>();
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX_PER_HOUR = 12;

function allowIp(ip: string) {
  const now = Date.now();
  const recent = (ipHits.get(ip) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (recent.length >= IP_MAX_PER_HOUR) {
    ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return true;
}

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const email = body.email.trim().toLowerCase();
    const ip = (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "local").split(",")[0].trim();
    if (!allowIp(ip)) {
      return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Same response as success to avoid revealing whether an account exists.
      return NextResponse.json({ ok: true, sent: false, message: "If this email is registered, a verification code is on its way." });
    }
    if (user.emailVerifiedAt) {
      return NextResponse.json({ error: "This email address is already verified. Please sign in.", code: "ALREADY_VERIFIED" }, { status: 400 });
    }

    const result = await issueEmailOtp({ id: user.id, email: user.email, fullName: user.fullName });
    if (!result.ok) {
      const status = result.code === "SEND_FAILED" ? 502 : 429;
      return NextResponse.json({ error: result.message, code: result.code, retryAfter: result.retryAfter }, { status });
    }

    await audit({
      actorId: user.id,
      actorRole: user.role,
      action: "EMAIL_VERIFICATION_CODE_SENT",
      entityType: "User",
      entityId: user.id,
      details: { delivery: result.sent ? "EMAIL" : "DEMO" },
    });

    const demo = isDemoMode();
    return NextResponse.json({
      ok: true,
      sent: result.sent,
      demoOtp: demo ? result.demoOtp : undefined,
      expiresInSeconds: result.expiresInSeconds,
      message: result.sent
        ? `We sent a 6-digit verification code to ${user.email}.`
        : demo
          ? "Demo mode: use the verification code shown below."
          : "If this email is registered, a verification code is on its way.",
    });
  } catch (e: any) {
    if (e?.name === "ZodError") return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: "Could not send verification code." }, { status: 500 });
  }
}
