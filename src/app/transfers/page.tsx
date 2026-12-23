"use client";
import DashboardShell from "@/components/DashboardShell";
import StatusBadge from "@/components/StatusBadge";
import { formatPKR } from "@/lib/format";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type User = { id: string; email: string; fullName: string; role: string };
type Account = { id: string; accountNumber: string; accountType: string; availableBalance: number; status: string };
type Ben = { id: string; nickname: string; accountNumber: string; accountTitle: string };
type Transfer = { id: string; toAccountNumber: string; toAccountTitle: string; amount: number; status: string; createdAt: string; failureReason?: string | null; cbsTransactionId?: string | null; note?: string | null };
type Match = { accountNumber: string; accountTitle: string; accountType: string; isOwn: boolean };
type LookupState = { status: "idle" | "loading" | "done" | "error"; query: string; matches: Match[]; error?: string };
type Limits = { dailyLimitPaisa: number; usedPaisa: number; remainingPaisa: number; perTransferLimitPaisa: number; resetsAt?: string };

function accountTypeLabel(type: string) {
  return type === "CURRENT" ? "Current" : "Savings";
}

export default function NewTransferPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Ben[]>([]);
  const [recent, setRecent] = useState<Transfer[]>([]);
  const [form, setForm] = useState({ fromAccountId: "", toAccountNumber: "", amount: "", note: "" });
  const [lookup, setLookup] = useState<LookupState>({ status: "idle", query: "", matches: [] });
  const [selectedTo, setSelectedTo] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingTransferId, setPendingTransferId] = useState<string | null>(null);
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [otpMode, setOtpMode] = useState<"DEMO" | "EMAIL" | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [loading, setLoading] = useState("");

  async function load() {
    const me = await fetch('/api/auth/me').then(r=>r.json());
    if (!me.user) { router.push('/login'); return; }
    setUser(me.user);
    const [a,b,t,l] = await Promise.all([
      fetch('/api/accounts/me').then(r=>r.json()),
      fetch('/api/beneficiaries').then(r=>r.json()),
      fetch('/api/transfers').then(r=>r.json()),
      fetch('/api/transfers/limits').then(r=>r.ok ? r.json() : null).catch(() => null),
    ]);
    setAccounts(a.accounts || []);
    setBeneficiaries(b.items || []);
    setRecent(t.items || []);
    if (l && typeof l.dailyLimitPaisa === "number") setLimits(l);
    if (!form.fromAccountId && a.accounts?.[0]) setForm(f=>({...f, fromAccountId: a.accounts[0].id}));
  }
  useEffect(()=>{ load(); }, []);

  const typedDestination = form.toAccountNumber.trim();

  // Look up the recipient (by account number or registered phone number) as the user types.
  useEffect(() => {
    if (!typedDestination || typedDestination.length < 8) {
      setLookup({ status: "idle", query: "", matches: [] });
      setSelectedTo("");
      return;
    }
    let cancelled = false;
    setLookup({ status: "loading", query: typedDestination, matches: [] });
    setSelectedTo("");
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/transfers/lookup?q=${encodeURIComponent(typedDestination)}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLookup({ status: "error", query: typedDestination, matches: [], error: data.error || "Recipient lookup failed." });
          return;
        }
        const matches: Match[] = data.matches || [];
        setLookup({ status: "done", query: typedDestination, matches });
        setSelectedTo(matches[0]?.accountNumber || "");
      } catch {
        if (!cancelled) setLookup({ status: "error", query: typedDestination, matches: [], error: "Recipient lookup failed. Please try again." });
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [typedDestination]);

  const verifiedTarget = lookup.status === "done" && lookup.query === typedDestination
    ? lookup.matches.find(m => m.accountNumber === selectedTo) || null
    : null;

  async function initiate(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setMsg("");
    if (!verifiedTarget) { setErr("Verify the recipient's account or phone number before continuing."); return; }
    setLoading('init');
    const idempotencyKey = (crypto?.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random()}`);
    const res = await fetch('/api/transfers', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ ...form, toAccountNumber: verifiedTarget.accountNumber, amount: Number(form.amount), idempotencyKey }) });
    const data = await res.json(); setLoading('');
    if (!res.ok) { setErr(data.error || 'Failed to initiate transfer'); if (data.limits) setLimits(data.limits); return; }
    setPendingTransferId(data.transfer.id);
    setDemoOtp(data.demoOtp || null);
    setOtpMode(data.otpMode || null);
    if (data.limits) setLimits(data.limits);
    setMsg(data.message || 'OTP sent.');
    load();
  }
  async function confirmOtp(e: React.FormEvent) {
    e.preventDefault(); if (!pendingTransferId) return;
    setErr(""); setMsg(""); setLoading('confirm');
    const res = await fetch(`/api/transfers/${pendingTransferId}/confirm`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ otp }) });
    const data = await res.json(); setLoading('');
    if (!res.ok) { setErr(data.error || 'Confirmation failed'); if (data.limits) setLimits(data.limits); load(); return; }
    setMsg(data.message || 'Transfer completed.');
    if (data.limits) setLimits(data.limits);
    setPendingTransferId(null); setOtp(''); setDemoOtp(null); setOtpMode(null); setForm(f=>({...f, amount:'', note:''}));
    load();
  }

  const ownTargets = accounts.filter(a => a.id !== form.fromAccountId && a.status === "ACTIVE");
  const hasQuickPick = ownTargets.length > 0 || beneficiaries.length > 0;
  const fromAccount = accounts.find(a => a.id === form.fromAccountId) || null;

  function changeFromAccount(nextId: string) {
    const nextAcct = accounts.find(a => a.id === nextId);
    setForm(f => {
      const next = { ...f, fromAccountId: nextId };
      if (nextAcct && f.toAccountNumber.trim().toUpperCase() === nextAcct.accountNumber.toUpperCase()) next.toAccountNumber = "";
      return next;
    });
  }

  function pickDestination(accountNumber: string) {
    if (!accountNumber) return;
    setForm(f => ({ ...f, toAccountNumber: accountNumber }));
  }

  function cancelOtp() {
    setPendingTransferId(null); setOtp(''); setDemoOtp(null); setOtpMode(null);
  }

  if (!user) return <div className="p-8 text-[#5F6B76]" role="status">Loading...</div>;
  return (
    <DashboardShell user={user} title="Pay & transfer" subtitle="Send money to any DBS account number or registered phone number. Verify the recipient's name, then confirm with OTP.">
      <div className="grid xl:grid-cols-[1.1fr_.9fr] gap-6">
        <div className="min-w-0 space-y-6">
          <div className="card overflow-hidden">
            <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[#D9DEE5]">
              <h2 className="section-title">Make a transfer</h2>
              <p className="text-sm text-[#5F6B76] mt-1">Funds are checked and posted through the mock core banking system. Balance is debited from sender and credited to receiver.</p>
            </div>
            <div className="p-4 sm:p-6">
              {err && <div className="mb-4 alert alert-error" role="alert">{err}</div>}
              {msg && <div className="mb-4 alert alert-success" role="status" aria-live="polite">{msg}</div>}

              {!pendingTransferId ? (
                <form onSubmit={initiate} className="grid md:grid-cols-2 gap-4 sm:gap-5">
                  <div className="md:col-span-2">
                    <label className="label" htmlFor="from-account">From account</label>
                    <select id="from-account" className="input" value={form.fromAccountId} onChange={e=>changeFromAccount(e.target.value)} required>
                      <option value="">Select account</option>
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.accountNumber} - {accountTypeLabel(a.accountType)} ({formatPKR(a.availableBalance)} available)</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="to-account">To account or phone number</label>
                    <input
                      id="to-account"
                      className="input"
                      value={form.toAccountNumber}
                      onChange={e => setForm({ ...form, toAccountNumber: e.target.value })}
                      placeholder="e.g. PKDBS2000000001 or 03007654321"
                      autoComplete="off"
                      spellCheck={false}
                      required
                    />
                    {hasQuickPick && (
                      <select
                        className="input mt-2"
                        aria-label="Quick pick my account or beneficiary"
                        value=""
                        onChange={e => pickDestination(e.target.value)}
                      >
                        <option value="">Quick pick: my account or saved beneficiary</option>
                        {ownTargets.length > 0 && (
                          <optgroup label="My accounts">
                            {ownTargets.map(a => (
                              <option key={a.id} value={a.accountNumber}>
                                {accountTypeLabel(a.accountType)} - {a.accountNumber} ({formatPKR(a.availableBalance)} available)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {beneficiaries.length > 0 && (
                          <optgroup label="Saved beneficiaries">
                            {beneficiaries.map(b => <option key={b.id} value={b.accountNumber}>{b.nickname} - {b.accountNumber}</option>)}
                          </optgroup>
                        )}
                      </select>
                    )}
                    {lookup.status === "idle" && !verifiedTarget && (
                      <p className="helper">Type any DBS account number or registered phone number. No need to add a beneficiary first.</p>
                    )}
                    {lookup.status === "loading" && (
                      <p className="helper" role="status">Looking up account holder...</p>
                    )}
                    {lookup.status === "error" && (
                      <p className="helper text-[#B00020]" role="alert">{lookup.error}</p>
                    )}
                    {verifiedTarget && (
                      <div className="mt-2 rounded-[6px] border border-[#9FD5B0] bg-[#F1FAF4] px-3 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0B6B2E]">Recipient verified</span>
                          {verifiedTarget.isOwn && <span className="text-[11px] font-medium text-[#0B6B2E]">Your own account</span>}
                        </div>
                        <div className="mt-1 text-[15px] font-semibold text-[#101820] break-words">{verifiedTarget.accountTitle}</div>
                        <div className="text-sm text-[#5F6B76] break-all">{verifiedTarget.accountNumber} · {accountTypeLabel(verifiedTarget.accountType)} · DBS Bank</div>
                        {lookup.matches.length > 1 && (
                          <div className="mt-2">
                            <label className="label" htmlFor="to-account-pick">This phone number has multiple accounts - choose one</label>
                            <select id="to-account-pick" className="input" value={selectedTo} onChange={e=>setSelectedTo(e.target.value)}>
                              {lookup.matches.map(m => (
                                <option key={m.accountNumber} value={m.accountNumber}>{m.accountTitle} - {m.accountNumber} ({accountTypeLabel(m.accountType)})</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="label" htmlFor="transfer-amount">Amount (PKR)</label>
                    <input id="transfer-amount" className="input" type="number" min="1" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.00" required />
                    <p className="helper">
                      {limits
                        ? `Limit per transfer: ${formatPKR(limits.perTransferLimitPaisa)} · Daily remaining: ${formatPKR(limits.remainingPaisa)} of ${formatPKR(limits.dailyLimitPaisa)}.`
                        : "Limit per transfer: PKR 200,000 · Daily limit: PKR 500,000."}
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <label className="label" htmlFor="transfer-note">Note (optional)</label>
                    <input id="transfer-note" className="input" value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="What's this transfer for?" />
                  </div>
                  <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pt-2 border-t border-[#EBEFF3]">
                    <p className="text-sm text-[#5F6B76]">You&apos;ll confirm this transfer with a one-time password.</p>
                    <button className="btn btn-primary w-full sm:w-auto sm:min-w-[180px] justify-center" disabled={loading==='init' || accounts.length===0 || !verifiedTarget}>{loading==='init'?'Processing...':'Continue'}</button>
                  </div>
                </form>
              ) : (
                <form onSubmit={confirmOtp} className="max-w-[520px] space-y-5">
                  <div className="rounded-[6px] bg-[#F7FAFD] border border-[#D6E8F7] p-5">
                    <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#005EB8] mb-2">Security verification</div>
                    <div className="text-[20px] font-semibold text-[#101820]">Confirm with OTP</div>
                    <p className="text-sm text-[#5F6B76] mt-2 leading-6">Enter the 6-digit one-time password to authorize this transfer. The transfer is posted only after OTP verification.</p>
                    {verifiedTarget && fromAccount && (
                      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm border-t border-[#D6E8F7] pt-3">
                        <dt className="text-[#5F6B76]">From</dt>
                        <dd className="text-[#101820] break-all">{fromAccount.accountNumber}</dd>
                        <dt className="text-[#5F6B76]">To</dt>
                        <dd className="text-[#101820] break-words font-semibold">{verifiedTarget.accountTitle} <span className="font-mono font-normal text-[#5F6B76] break-all">({verifiedTarget.accountNumber})</span></dd>
                        {Number(form.amount) > 0 && (<><dt className="text-[#5F6B76]">Amount</dt><dd className="text-[#101820] font-semibold">{formatPKR(Math.round(Number(form.amount) * 100))}</dd></>)}
                      </dl>
                    )}
                    {demoOtp && <div className="mt-4 flex flex-wrap items-center gap-2 sm:gap-3 bg-white border border-[#D9DEE5] rounded-[6px] px-3 sm:px-4 py-3 w-full sm:w-auto"><span className="text-sm text-[#5F6B76]">Demo OTP</span><span className="font-mono text-[20px] sm:text-[22px] font-semibold tracking-[0.12em] text-[#101820] break-all">{demoOtp}</span></div>}
                    {!demoOtp && otpMode === "EMAIL" && <p className="helper mt-4">For your security, the 6-digit code is not shown on this screen. Check the email address registered on your account.</p>}
                  </div>
                  <div>
                    <label className="label" htmlFor="transfer-otp">One-time password</label>
                    <input id="transfer-otp" className="input w-full sm:max-w-[240px] tracking-[0.2em] font-mono text-lg" value={otp} onChange={e=>setOtp(e.target.value)} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" required />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <button className="btn btn-primary w-full sm:w-auto sm:min-w-[180px] justify-center" disabled={loading==='confirm'}>{loading==='confirm'?'Confirming...':'Confirm transfer'}</button>
                    <button type="button" className="btn btn-secondary w-full sm:w-auto justify-center" onClick={cancelOtp}>Cancel</button>
                  </div>
                </form>
              )}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[#D9DEE5]">
              <h2 className="section-title">Recent transfers</h2>
              <p className="text-sm text-[#5F6B76] mt-1">Track transfer status and details.</p>
            </div>
            <div className="p-2 md:p-3">
              {recent.length === 0 ? <div className="text-sm text-[#5F6B76] p-4 sm:p-6">No transfers yet.</div> : (
                <div className="overflow-x-auto">
                  <table className="table">
                    <caption className="sr-only">Recent transfers</caption>
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">To</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Status</th>
                        <th scope="col">Reference</th>
                        <th scope="col">Note / reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map(t => (
                        <tr key={t.id}>
                          <td className="text-[#5F6B76] whitespace-nowrap">{new Date(t.createdAt).toLocaleString('en-PK')}</td>
                          <td><div className="font-medium text-[#101820] break-all">{t.toAccountNumber}</div><div className="text-xs text-[#5F6B76]">{t.toAccountTitle}</div></td>
                          <td className="font-semibold text-[#101820]">{formatPKR(t.amount)}</td>
                          <td><StatusBadge status={t.status} /></td>
                          <td className="text-sm break-all">
                            {t.cbsTransactionId ? (
                              <a href={`/transactions/${encodeURIComponent(t.cbsTransactionId)}`} className="font-mono text-xs font-semibold">{t.cbsTransactionId}</a>
                            ) : (
                              <span className="text-[#7A8694]">-</span>
                            )}
                          </td>
                          <td className="text-sm text-[#5F6B76]">{t.failureReason || t.note || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-6">
          <div className="card overflow-hidden">
            <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[#D9DEE5]">
              <h2 className="section-title">From your accounts</h2>
              <p className="text-sm text-[#5F6B76] mt-1">Available balances (mock CBS).</p>
            </div>
            <div className="p-4 sm:p-5 space-y-4">
              {accounts.length === 0 ? <div className="text-sm text-[#5F6B76]">No active account. Complete account opening first.</div> : accounts.map(a => (
                <div key={a.id} className="border border-[#D9DEE5] rounded-[6px] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-semibold text-[#101820]">{accountTypeLabel(a.accountType)} Account</div>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="font-mono text-sm text-[#5F6B76] mt-2 break-all">{a.accountNumber}</div>
                  <div className="mt-3 text-[22px] sm:text-[24px] font-light text-[#101820] break-words">{formatPKR(a.availableBalance)}</div>
                  <div className="text-xs text-[#5F6B76] mt-1">Available balance</div>
                </div>
              ))}
            </div>
          </div>
          {limits && (
            <div className="card p-4 sm:p-6">
              <h2 className="section-title mb-4">Your transfer limits</h2>
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-[#5F6B76]">Used today</span>
                    <span className="font-semibold text-[#101820]">{formatPKR(limits.usedPaisa)}</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-[#EBEFF3] overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={limits.dailyLimitPaisa} aria-valuenow={Math.min(limits.usedPaisa, limits.dailyLimitPaisa)} aria-label="Daily transfer limit used">
                    <div className="h-full bg-[#005EB8]" style={{ width: `${Math.min(100, limits.dailyLimitPaisa > 0 ? (limits.usedPaisa / limits.dailyLimitPaisa) * 100 : 0)}%` }} />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[#5F6B76]">Daily limit</span>
                  <span className="font-semibold text-[#101820]">{formatPKR(limits.dailyLimitPaisa)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[#5F6B76]">Remaining today</span>
                  <span className="font-semibold text-[#0B6B2E]">{formatPKR(limits.remainingPaisa)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[#5F6B76]">Per transfer</span>
                  <span className="font-semibold text-[#101820]">{formatPKR(limits.perTransferLimitPaisa)}</span>
                </div>
                <p className="text-xs text-[#5F6B76] leading-5">Daily usage resets at midnight Pakistan time. Reversed transfers restore your remaining limit.</p>
              </div>
            </div>
          )}
          <div className="card p-4 sm:p-6">
            <h2 className="section-title mb-4">Transfer security</h2>
            <ul className="text-sm text-[#5F6B76] space-y-3">
              {['Type any DBS account number or registered phone number; the recipient name is shown for verification before you send.','Balance, account ownership, per-transfer and daily limits checked on the server.','Idempotency key prevents duplicate transfers.','OTP is required before posting to CBS.','Both sender and recipient get in-app notifications, and every status change is recorded.'].map(x=>(
                <li key={x} className="flex gap-3"><span className="mt-0.5 text-[#005EB8]"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg></span><span>{x}</span></li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
