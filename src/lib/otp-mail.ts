import { isEmailConfigured, sendEmail } from "./email";

function escapeHtml(value: string) {
  return value
    .replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

// Seeded demo customers use @dbs.pk addresses that cannot receive mail. In secure
// (non-demo) mode their transfer OTPs can optionally be routed to a monitored inbox
// via DEMO_OTP_INBOX so the seeded accounts stay demonstrable without showing OTPs on screen.
export function otpDeliveryAddress(email: string): string | null {
  const trimmed = (email || "").trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().endsWith("@dbs.pk")) {
    const inbox = (process.env.DEMO_OTP_INBOX || "").trim();
    return inbox || null;
  }
  return trimmed;
}

export async function sendTransferOtpEmail(opts: {
  to: string;
  code: string;
  fullName: string;
  amountPaisa: number;
  fromAccountNumber: string;
  toAccountTitle: string;
  toAccountNumber: string;
  expiresMinutes?: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isEmailConfigured()) {
    return { ok: false, error: "Email delivery is not configured on this server." };
  }
  const amount = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(opts.amountPaisa / 100);
  const minutes = opts.expiresMinutes ?? 5;
  const name = escapeHtml(opts.fullName || "Customer");
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#101820">
      <div style="background:#012169;color:#ffffff;padding:20px 24px;border-radius:10px 10px 0 0">
        <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">Bank of America · Digital Banking (Demo)</div>
        <div style="font-size:20px;font-weight:700;margin-top:6px">Authorize your transfer</div>
      </div>
      <div style="border:1px solid #d9dee5;border-top:0;padding:24px;border-radius:0 0 10px 10px">
        <p style="margin:0 0 12px">Dear ${name},</p>
        <p style="margin:0 0 16px">Use this one-time password to authorize your transfer of <strong>PKR ${amount}</strong> from account <strong>${escapeHtml(opts.fromAccountNumber)}</strong> to <strong>${escapeHtml(opts.toAccountTitle)}</strong> (${escapeHtml(opts.toAccountNumber)}).</p>
        <div style="background:#f4f6fa;border:1px solid #d9dee5;border-radius:8px;padding:16px;text-align:center;font-size:30px;font-weight:700;letter-spacing:8px;font-family:Consolas,monospace">${escapeHtml(opts.code)}</div>
        <p style="margin:16px 0 0;font-size:13px;color:#5f6b76">This code expires in ${minutes} minutes and can be used only once. If you did not request this transfer, do not share the code — sign in and review your recent activity.</p>
      </div>
    </div>`;
  const text = `Your transfer authorization code is ${opts.code}. It expires in ${minutes} minutes. Transfer amount: PKR ${amount} from ${opts.fromAccountNumber} to ${opts.toAccountTitle} (${opts.toAccountNumber}). Never share this code.`;
  const result = await sendEmail({
    to: opts.to,
    subject: `Your transfer authorization code: ${opts.code}`,
    html,
    text,
  });
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
