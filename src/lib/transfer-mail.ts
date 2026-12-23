import { isDemoMode } from "./demo-mode";
import { isEmailConfigured, sendEmail } from "./email";

function escapeHtml(value: string) {
  return value
    .replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

function deliverable(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  if (trimmed.toLowerCase().endsWith("@dbs.pk")) return null; // seeded demo addresses cannot receive mail
  return trimmed;
}

function pkr(paisa: number) {
  return `PKR ${new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paisa / 100)}`;
}

function mailHtml(title: string, intro: string, rows: [string, string][], footer: string) {
  const rowsHtml = rows
    .map(([k, v]) => `<tr><td style="padding:6px 0;color:#5f6b76;font-size:13px;width:170px">${escapeHtml(k)}</td><td style="padding:6px 0;font-weight:600;font-size:14px;word-break:break-all">${escapeHtml(v)}</td></tr>`)
    .join("");
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#101820">
      <div style="background:#012169;color:#ffffff;padding:20px 24px;border-radius:10px 10px 0 0">
        <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">Bank of America · Digital Banking (Demo)</div>
        <div style="font-size:20px;font-weight:700;margin-top:6px">${escapeHtml(title)}</div>
      </div>
      <div style="border:1px solid #d9dee5;border-top:0;padding:24px;border-radius:0 0 10px 10px">
        <p style="margin:0 0 16px;line-height:1.55">${escapeHtml(intro)}</p>
        <table style="width:100%;border-collapse:collapse;border-top:1px solid #e5e9ef">${rowsHtml}</table>
        <p style="margin:18px 0 0;font-size:12px;color:#5f6b76;line-height:1.6">${escapeHtml(footer)}</p>
      </div>
    </div>`;
}

// Fire-and-forget style transactional emails for completed / reversed transfers.
// Skipped in demo mode and when Brevo is not configured; never throws.
export async function sendTransferEmails(opts: {
  kind: "COMPLETED" | "REVERSED";
  reference: string;
  amountPaisa: number;
  fromAccountNumber: string;
  toAccountNumber: string;
  toAccountTitle?: string | null;
  senderName: string;
  senderEmail?: string | null;
  recipientEmail?: string | null;
  note?: string | null;
  reason?: string | null;
}): Promise<void> {
  if (isDemoMode() || !isEmailConfigured()) return;
  try {
    const amount = pkr(opts.amountPaisa);
    const jobs: Promise<unknown>[] = [];

    if (opts.kind === "COMPLETED") {
      const senderTo = deliverable(opts.senderEmail);
      if (senderTo) {
        jobs.push(sendEmail({
          to: senderTo,
          subject: `Transfer completed: ${amount} to ${opts.toAccountNumber} (${opts.reference})`,
          html: mailHtml(
            "Transfer completed",
            `Your transfer has been posted successfully.`,
            [
              ["Amount", amount],
              ["From account", opts.fromAccountNumber],
              ["To account", opts.toAccountNumber],
              ["Recipient", opts.toAccountTitle || "DBS account holder"],
              ["Reference", opts.reference],
              ...(opts.note ? ([["Note", opts.note]] as [string, string][]) : []),
            ],
            "This is an automated demo notification. No real banking service is connected.",
          ),
        }));
      }
      const recipientTo = deliverable(opts.recipientEmail);
      if (recipientTo) {
        jobs.push(sendEmail({
          to: recipientTo,
          subject: `Funds received: ${amount} from ${opts.senderName} (${opts.reference})`,
          html: mailHtml(
            "Funds received",
            `${opts.senderName} sent money to your account.`,
            [
              ["Amount", amount],
              ["From", `${opts.senderName} · ${opts.fromAccountNumber}`],
              ["To account", opts.toAccountNumber],
              ["Reference", opts.reference],
              ...(opts.note ? ([["Note", opts.note]] as [string, string][]) : []),
            ],
            "This is an automated demo notification. No real banking service is connected.",
          ),
        }));
      }
    } else {
      const reasonText = opts.reason || "Reversed by bank operations";
      const senderTo = deliverable(opts.senderEmail);
      if (senderTo) {
        jobs.push(sendEmail({
          to: senderTo,
          subject: `Transfer reversed: ${amount} refunded (${opts.reference})`,
          html: mailHtml(
            "Transfer reversed — funds returned",
            `A transfer from your account was reversed and the amount has been returned to your available balance.`,
            [
              ["Amount", amount],
              ["Original from account", opts.fromAccountNumber],
              ["Original to account", opts.toAccountNumber],
              ["Original reference", opts.reference],
              ["Reason", reasonText],
            ],
            "This is an automated demo notification. No real banking service is connected.",
          ),
        }));
      }
      const recipientTo = deliverable(opts.recipientEmail);
      if (recipientTo) {
        jobs.push(sendEmail({
          to: recipientTo,
          subject: `Transfer reversed: ${amount} debited (${opts.reference})`,
          html: mailHtml(
            "Incoming transfer reversed",
            `A transfer credited to your account has been reversed by bank operations and the amount was debited from your available balance.`,
            [
              ["Amount", amount],
              ["From account", opts.fromAccountNumber],
              ["Your account", opts.toAccountNumber],
              ["Reference", opts.reference],
              ["Reason", reasonText],
            ],
            "This is an automated demo notification. No real banking service is connected.",
          ),
        }));
      }
    }

    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("Transfer email notification failed:", e);
  }
}
