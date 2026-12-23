"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ReverseTransferForm({ reference }: { reference: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setMsg("");
    setBusy(true);
    const res = await fetch(`/api/admin/transactions/${encodeURIComponent(reference)}/reverse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(data.error || "Reversal failed."); return; }
    setMsg(data.message || "Transfer reversed.");
    setReason("");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {msg && <div className="alert alert-success" role="status">{msg}</div>}
      <div>
        <label className="label" htmlFor="reversal-reason">Reversal reason</label>
        <input
          id="reversal-reason"
          className="input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          minLength={3}
          required
          placeholder="e.g. Customer dispute accepted — duplicate transfer"
          disabled={busy}
        />
        <p className="helper">
          Reversal debits the recipient and credits the sender in the mock CBS. It is rejected automatically if the recipient does not have enough available balance. Both parties are notified and the action is written to the audit log.
        </p>
      </div>
      <button type="submit" className="btn btn-danger" disabled={busy || reason.trim().length < 3}>
        {busy ? "Reversing..." : "Reverse transfer"}
      </button>
    </form>
  );
}
