import { isDemoMode } from "./demo-mode";

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text?: string;
};

export type EmailResult =
  | { ok: true; provider: "brevo" }
  | { ok: false; error: string };

export function isDemoEmailMode() {
  const raw = (process.env.EMAIL_DEMO_MODE || "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(raw)) return true;
  if (["false", "0", "no", "off"].includes(raw)) return false;
  // Default: only fall back to console/demo codes in demo mode when no email provider is configured.
  return isDemoMode() && !isEmailConfigured();
}

export function isEmailConfigured() {
  return Boolean(process.env.BREVO_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

function stripHtml(html: string) {
  return html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    return { ok: false, error: "Email service is not configured." };
  }

  const fromName = process.env.EMAIL_FROM_NAME?.trim() || "Bank of America";

  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: from },
        to: [{ email: message.to }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text || stripHtml(message.html),
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("Brevo send failed:", res.status, body.slice(0, 300));
      if (res.status === 401) {
        return { ok: false, error: "Brevo rejected the API key or this server's IP is not authorised in Brevo." };
      }
      if (res.status === 400) {
        return { ok: false, error: "Brevo rejected the sender address. Verify it under Senders in your Brevo account." };
      }
      return { ok: false, error: "The email service could not send this message. Please try again." };
    }

    return { ok: true, provider: "brevo" };
  } catch (e) {
    console.error("Brevo send error:", e);
    return { ok: false, error: "Could not reach the email service. Please try again." };
  }
}
