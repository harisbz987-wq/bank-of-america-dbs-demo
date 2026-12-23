"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DisputeActions({ disputeId }: { disputeId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "REVERSE" | "REJECT">("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function act(action: "REVERSE" | "REJECT") {
    setErr(""); setMsg(""); setBusy(action);
    const res = await fetch(`/api/admin/disputes/${encodeURIComponent(disputeId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, note }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) { setErr(data.error || "Action failed."); return; }
    setMsg(data.message || "Done.");
    setNote("");
    router.refresh();
  }

  return (
    <div className="space-y-2 min-w-[230px]">
      {err && <div className="text-xs text-[#B8102A]" role="alert">{err}</div>}
      {msg && <div className="text-xs text-[#0B6B2E]" role="status">{msg}</div>}
      <label htmlFor={`dispute-note-${disputeId}`} className="block text-xs font-semibold text-slate-700">
        Resolution note {`(required to reject)`}
      </label>
      <input
        id={`dispute-note-${disputeId}`}
        className="input min-h-[34px] text-xs"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="e.g. Verified with customer; reversing"
        disabled={Boolean(busy)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-danger min-h-[34px] px-3 text-xs"
          onClick={() => act("REVERSE")}
          disabled={Boolean(busy)}
          title={note.trim() ? "" : "Uses the customer's dispute reason as the reversal reason"}
        >
          {busy === "REVERSE" ? "Reversing..." : "Accept & reverse"}
        </button>
        <button
          type="button"
          className="btn btn-secondary min-h-[34px] px-3 text-xs"
          onClick={() => act("REJECT")}
          disabled={Boolean(busy) || note.trim().length === 0}
        >
          {busy === "REJECT" ? "Rejecting..." : "Reject dispute"}
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Accepting reverses the transfer in the mock CBS (balance checks apply) and notifies both parties. Rejecting requires a note and notifies the customer.
      </p>
    </div>
  );
}
