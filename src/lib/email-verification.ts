import { prisma } from "./prisma";
import { createOtp } from "./otp";
import { isDemoEmailMode, isEmailConfigured, sendEmail } from "./email";

const COOLDOWN_MS = 60 * 1000;
const MAX_PER_HOUR = 5;
const EXPIRY_MINUTES = 5;

type OtpPurpose = "EMAIL_VERIFY" | "PASSWORD_RESET";

export type IssueEmailOtpResult =
  | { ok: true; sent: boolean; demoOtp?: string; expiresAt: Date; expiresInSeconds: number }
  | { ok: false; code: "COOLDOWN" | "RATE_LIMITED" | "SEND_FAILED"; message: string; retryAfter?: number };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

type BankEmailContent = {
  preheader: string;
  eyebrow: string;
  title: string;
  intro: string;
  codeLabel: string;
  noticeTitle: string;
  bullets: string[];
  helpText: string;
  footerNote: string;
};

function renderBankEmail(fullName: string, code: string, content: BankEmailContent) {
  const name = escapeHtml(fullName || "Customer");
  const spacedCode = code.split("").join("&nbsp;&nbsp;");
  const bullets = content.bullets
    .map((b) => `<tr><td style="font-size:12.5px;line-height:19px;color:#4b5563;padding:2px 0;">&bull;&nbsp; ${b}</td></tr>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${content.title}</title>
  </head>
  <body style="margin:0;padding:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${content.preheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef2f7;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #dbe2ea;border-radius:10px;overflow:hidden;">

            <!-- Bank header -->
            <tr>
              <td style="background:#012169;padding:20px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td align="left" style="font-size:21px;font-weight:bold;color:#ffffff;letter-spacing:0.2px;font-family:Arial,Helvetica,sans-serif;">Bank&nbsp;of&nbsp;America</td>
                    <td align="right" style="font-size:10px;font-weight:bold;color:#b9c6e4;letter-spacing:1.6px;text-transform:uppercase;white-space:nowrap;">Online Banking</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr><td style="height:4px;background:#E31837;font-size:0;line-height:0;">&nbsp;</td></tr>

            <!-- Body -->
            <tr>
              <td style="padding:34px 32px 6px;">
                <div style="font-size:11px;font-weight:bold;letter-spacing:1.8px;text-transform:uppercase;color:#0047AB;margin-bottom:10px;">${content.eyebrow}</div>
                <h1 style="margin:0 0 14px;font-size:25px;line-height:32px;color:#012169;font-weight:bold;">${content.title}</h1>
                <p style="margin:0 0 8px;font-size:15px;line-height:24px;color:#374151;">Hi ${name},</p>
                <p style="margin:0;font-size:15px;line-height:24px;color:#374151;">
                  ${content.intro}
                </p>
              </td>
            </tr>

            <!-- Code box -->
            <tr>
              <td style="padding:26px 32px 8px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f5f8fc;border:1px solid #d7e0ee;border-left:5px solid #012169;border-radius:6px;">
                  <tr>
                    <td align="center" style="padding:24px 18px 22px;">
                      <div style="font-size:11px;font-weight:bold;letter-spacing:1.8px;text-transform:uppercase;color:#5b6b82;margin-bottom:12px;">${content.codeLabel}</div>
                      <div style="font-size:36px;line-height:44px;font-weight:bold;color:#012169;letter-spacing:2px;font-family:'Courier New',Courier,monospace;">${spacedCode}</div>
                      <div style="font-size:12px;line-height:18px;color:#64748b;margin-top:12px;">This code expires in ${EXPIRY_MINUTES} minutes and can be used only once.</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Security notice -->
            <tr>
              <td style="padding:20px 32px 0;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fbfcfe;border:1px solid #e5eaf2;border-radius:6px;">
                  <tr>
                    <td style="padding:16px 18px;">
                      <div style="font-size:13px;font-weight:bold;color:#012169;margin-bottom:8px;">${content.noticeTitle}</div>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                        ${bullets}
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 32px 30px;">
                <p style="margin:0;font-size:13px;line-height:21px;color:#6b7280;">
                  ${content.helpText}
                </p>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="background:#f5f7fa;border-top:1px solid #e5eaf2;padding:20px 32px;">
                <p style="margin:0 0 6px;font-size:11px;line-height:17px;color:#8a94a3;">
                  Bank of America Online Banking &bull; Account security notification
                </p>
                <p style="margin:0;font-size:10.5px;line-height:16px;color:#9aa4b2;">
                  ${content.footerNote}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function verificationEmailHtml(fullName: string, code: string) {
  return renderBankEmail(fullName, code, {
    preheader: `Your Bank of America verification code is ${code}. It expires in ${EXPIRY_MINUTES} minutes.`,
    eyebrow: "Account security",
    title: "Verify your email address",
    intro: "Thanks for choosing Bank of America Online Banking. Enter the verification code below to confirm this email address and activate your account.",
    codeLabel: "Your verification code",
    noticeTitle: "Keep your account secure",
    bullets: [
      "Never share this code with anyone, including anyone who contacts you.",
      "Bank of America will never ask you for this code by phone, text or email.",
      "If you did not request this code, you can safely ignore this email.",
    ],
    helpText: "Need help? Reply to this email or contact Online Banking support. Please do not forward this message.",
    footerNote: "This message was sent to the email address on file for your account. University project simulation &mdash; not affiliated with Bank of America Corporation.",
  });
}

export function passwordResetEmailHtml(fullName: string, code: string) {
  return renderBankEmail(fullName, code, {
    preheader: `Your Bank of America password reset code is ${code}. It expires in ${EXPIRY_MINUTES} minutes.`,
    eyebrow: "Password reset",
    title: "Reset your password",
    intro: "We received a request to reset the password for your Bank of America Online Banking account. Enter the code below to continue and choose a new password.",
    codeLabel: "Your password reset code",
    noticeTitle: "Didn't request a reset?",
    bullets: [
      "Never share this code with anyone, including anyone who contacts you.",
      "Bank of America will never ask you for this code by phone, text or email.",
      "If you did not request a password reset, ignore this email — your password will not change.",
    ],
    helpText: "Need help? Reply to this email or contact Online Banking support. Please do not forward this message.",
    footerNote: "This message was sent because a password reset was requested for your account. University project simulation &mdash; not affiliated with Bank of America Corporation.",
  });
}

const PURPOSES: Record<OtpPurpose, { subject: string; html: (name: string, code: string) => string; text: (code: string) => string }> = {
  EMAIL_VERIFY: {
    subject: "Your Bank of America verification code",
    html: verificationEmailHtml,
    text: (code) => `Your Bank of America verification code is ${code}. It expires in ${EXPIRY_MINUTES} minutes. If you did not request this code, you can safely ignore this email.`,
  },
  PASSWORD_RESET: {
    subject: "Reset your Bank of America password",
    html: passwordResetEmailHtml,
    text: (code) => `Your Bank of America password reset code is ${code}. It expires in ${EXPIRY_MINUTES} minutes. If you did not request a password reset, you can safely ignore this email.`,
  },
};

async function issueOtp(user: { id: string; email: string; fullName: string }, purpose: OtpPurpose): Promise<IssueEmailOtpResult> {
  const latest = await prisma.otpCode.findFirst({
    where: { userId: user.id, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (latest) {
    const elapsed = Date.now() - latest.createdAt.getTime();
    if (elapsed < COOLDOWN_MS) {
      const retryAfter = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
      return { ok: false, code: "COOLDOWN", message: `Please wait ${retryAfter} seconds before requesting another code.`, retryAfter };
    }
  }

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await prisma.otpCode.count({
    where: { userId: user.id, purpose, createdAt: { gte: hourAgo } },
  });
  if (recentCount >= MAX_PER_HOUR) {
    return { ok: false, code: "RATE_LIMITED", message: "Too many codes requested. Please try again in an hour." };
  }

  // Only the newest code should stay valid.
  await prisma.otpCode.updateMany({
    where: { userId: user.id, purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const { code, expiresAt } = await createOtp(user.id, purpose);
  const expiresInSeconds = Math.round((expiresAt.getTime() - Date.now()) / 1000);

  if (isDemoEmailMode()) {
    console.log(`[EMAIL DEMO] ${purpose} code for ${user.email}: ${code}`);
    return { ok: true, sent: false, demoOtp: code, expiresAt, expiresInSeconds };
  }

  if (!isEmailConfigured()) {
    // No email provider available in secure mode: do not silently pretend an email was sent.
    await prisma.otpCode.updateMany({
      where: { userId: user.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return { ok: false, code: "SEND_FAILED", message: "Email delivery is not configured on this server. Please contact support." };
  }

  const mail = PURPOSES[purpose];
  const result = await sendEmail({
    to: user.email,
    subject: mail.subject,
    html: mail.html(user.fullName, code),
    text: mail.text(code),
  });

  if (!result.ok) {
    // Free the cooldown so the customer can retry immediately after a provider error.
    await prisma.otpCode.updateMany({
      where: { userId: user.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return { ok: false, code: "SEND_FAILED", message: result.error };
  }

  return { ok: true, sent: true, expiresAt, expiresInSeconds };
}

export function issueEmailOtp(user: { id: string; email: string; fullName: string }) {
  return issueOtp(user, "EMAIL_VERIFY");
}

export function issuePasswordResetOtp(user: { id: string; email: string; fullName: string }) {
  return issueOtp(user, "PASSWORD_RESET");
}
