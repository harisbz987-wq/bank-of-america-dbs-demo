import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { avatarUrlFor, deleteAvatarFile, storeAvatar, validateAvatar } from "@/lib/avatar";
import { issueEmailOtp } from "@/lib/email-verification";
import { isDemoMode } from "@/lib/demo-mode";
import bcrypt from "bcryptjs";
import { z } from "zod";

const schema = z.object({
  fullName: z.string().min(3),
  email: z.string().email(),
  phone: z.string().min(10),
  cnic: z.string().min(13),
  dob: z.string(),
  address: z.string().min(5),
  password: z.string().min(8),
});

export async function POST(req: Request) {
  let storedAvatar: string | null = null;
  try {
    const contentType = req.headers.get("content-type") || "";
    let raw: Record<string, unknown>;
    let avatarFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      raw = {};
      for (const [key, value] of form.entries()) {
        if (typeof value === "string") raw[key] = value;
      }
      const candidate = form.get("avatar") || form.get("file");
      if (candidate instanceof File && candidate.size > 0) {
        const check = validateAvatar(candidate);
        if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
        avatarFile = candidate;
      }
    } else {
      raw = await req.json();
    }

    const body = schema.parse(raw);
    const existing = await prisma.user.findFirst({ where: { OR: [{ email: body.email }, { cnic: body.cnic }] } });
    if (existing) return NextResponse.json({ error: "An account with this email or CNIC already exists." }, { status: 409 });
    const passwordHash = await bcrypt.hash(body.password, 10);
    const user = await prisma.user.create({
      data: {
        fullName: body.fullName,
        email: body.email.toLowerCase(),
        phone: body.phone,
        cnic: body.cnic,
        dob: new Date(body.dob),
        address: body.address,
        passwordHash,
        role: "CUSTOMER",
      },
    });

    if (avatarFile) {
      storedAvatar = await storeAvatar(user.id, avatarFile);
      await prisma.user.update({ where: { id: user.id }, data: { avatarPath: storedAvatar } });
    }

    await audit({ actorId: user.id, actorRole: user.role, action: "CUSTOMER_REGISTERED", entityType: "User", entityId: user.id, details: { email: user.email, profilePhoto: Boolean(avatarFile) } });

    // Send the email verification code. Registration succeeds even if the mail
    // provider is temporarily unavailable; the customer can resend from /verify-email.
    let otp: Awaited<ReturnType<typeof issueEmailOtp>> | null = null;
    try {
      otp = await issueEmailOtp({ id: user.id, email: user.email, fullName: user.fullName });
    } catch (err) {
      console.error("Failed to issue verification code on registration:", err);
    }

    const demo = isDemoMode();
    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        avatarUrl: avatarFile ? avatarUrlFor(user.id) : null,
      },
      requiresEmailVerification: true,
      emailSent: Boolean(otp && otp.ok && otp.sent),
      demoOtp: demo && otp && otp.ok ? otp.demoOtp : undefined,
      verificationMessage: otp && otp.ok
        ? (otp.sent
            ? `We sent a 6-digit verification code to ${user.email}.`
            : demo
              ? "Demo mode: use the verification code shown on the next screen."
              : `If ${user.email} can receive mail, a 6-digit verification code is on its way.`)
        : "Your account was created, but the verification email could not be sent yet. Use Resend code on the next screen.",
    });
  } catch (e: any) {
    if (storedAvatar) await deleteAvatarFile(storedAvatar);
    if (e?.name === "ZodError") return NextResponse.json({ error: "Invalid input.", issues: e.issues }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: "Registration failed." }, { status: 500 });
  }
}
