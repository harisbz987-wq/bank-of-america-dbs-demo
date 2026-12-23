"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DisputeForm({
  reference,
  existingStatus,
  existingReason,
  reversed = false,
}: {
  reference: string;
  existingStatus?: string | null;
  existingReason?: string | null;
  reversed?: boolean;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setMsg("");
    setBusy(true);
    const res = await fetch(`/api/transactions/${encodeURIComponent(reference)}/dispute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(data.error || "Could not submit the dispute."); return; }
    setMsg(data.message || "Dispute submitted.");
    setReason("");
    router.refresh();
  }

  if (reversed && !existingStatus) {
    return (
      <p className="text-sm text-slate-500">
        This transfer has already been reversed and the funds returned. If you still have a concern, please contact support.
      </p>
    );
  }

  if (existingStatus) {
    const label = existingStatus === "OPEN" ? "Under review" : existingStatus === "RESOLVED" ? "Resolved — transfer reversed" : "Closed — not upheld";
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge ${existingStatus === "OPEN" ? "badge-amber" : existingStatus === "RESOLVED" ? "badge-green" : "badge-red"}`}>{label}</span>
        </div>
        {existingReason && <p className="text-sm text-slate-600 break-words"><span className="font-semibold text-slate-800">Your reason:</span> {existingReason}</p>}
        <p className="text-xs text-slate-500">Operations reviews disputes and you will receive an in-app notification when a decision is made.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {msg && <div className="alert alert-success" role="status">{msg}</div>}
      <div>
        <label className="label" htmlFor="dispute-reason">What went wrong?</label>
        <textarea
          id="dispute-reason"
          className="input min-h-[92px]"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          minLength={5}
          required
          placeholder="e.g. I did not authorize this transfer, or the amount / recipient is incorrect."
          disabled={busy}
        />
        <p className="helper">Operations can reverse the transfer back to the sender if the dispute is accepted. Never share your password or OTP with anyone.</p>
      </div>
      <button type="submit" className="btn btn-secondary" disabled={busy || reason.trim().length < 5}>
        {busy ? "Submitting..." : "Submit dispute"}
      </button>
    </form>
  );
}
