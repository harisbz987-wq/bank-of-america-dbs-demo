"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type DemoAccount = {
  label: string;
  email: string;
  password: string;
  initials: string;
  grad: string;
};

function formatCountdown(totalSeconds: number) {
  const safe = Math.max(0, totalSeconds);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function LoginCard({ compact = false, demoAccounts = [] }: { compact?: boolean; demoAccounts?: DemoAccount[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockEmail, setLockEmail] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [blockedMessage, setBlockedMessage] = useState("");

  const isLocked = Boolean(lockedUntil) && remaining > 0 && email.trim().toLowerCase() === lockEmail;

  useEffect(() => {
    if (!lockedUntil) {
      setRemaining(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        const lockedFor = lockEmail;
        setLockedUntil(null);
        setLockEmail("");
        setError("");
        if (lockedFor) setInfo("The 3-minute wait is over. You can try signing in again.");
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [lockedUntil, lockEmail]);

  function autofill(d: DemoAccount) {
    setEmail(d.email); setPassword(d.password); setError("");
    setLockedUntil(null); setLockEmail(""); setRemaining(0); setShowPass(false);
    setBlockedMessage("");
    setInfo(`${d.label} credentials loaded. Click "Sign in" to proceed.`);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setInfo("");
    if (isLocked) return;
    setBlockedMessage("");
    setLoading(true);
    const res = await fetch('/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ email, password }) });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      if ((data as any).code === "EMAIL_NOT_VERIFIED") {
        router.push(`/verify-email?email=${encodeURIComponent((data as any).email || email)}&send=1`);
        return;
      }
      if ((data as any).code === "ACCOUNT_BLOCKED") {
        setBlockedMessage((data as any).error || "Your account has been blocked by an administrator. Please contact support.");
        return;
      }
      if ((data as any).code === "TEMP_LOCKED") {
        const until = (data as any).lockedUntil
          ? new Date((data as any).lockedUntil).getTime()
          : Date.now() + (Number((data as any).retryAfter) || 180) * 1000;
        setLockedUntil(until);
        setLockEmail(email.trim().toLowerCase());
        setRemaining(Math.max(1, Math.ceil((until - Date.now()) / 1000)));
        setError((data as any).error || "Too many failed login attempts. Please wait 3:00 before trying again.");
        return;
      }
      setError((data as any).error || 'Invalid credentials. Please check your email and password.'); return;
    }
    setLockedUntil(null); setLockEmail(""); setRemaining(0);
    router.push('/dashboard'); router.refresh();
  }

  const demos = demoAccounts;

  return (
    <div className="bg-white rounded-3xl shadow-[0_24px_60px_-12px_rgba(1,33,105,0.14),0_0_0_1px_rgba(226,232,240,0.85)] border border-slate-200/70 overflow-hidden relative z-10" id="login-card">
      <div className="h-1.5 w-full bg-gradient-to-r from-[#012169] via-[#0047AB] to-[#E31837]"></div>
      <div className="p-5 sm:p-9">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-6 sm:mb-7">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#012169] tracking-tight">Secure account access</h2>
            <p className="text-sm text-slate-500 mt-1.5">Sign in to view your accounts and manage your banking.</p>
          </div>
          <div className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-bold tracking-wide">
            <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/></svg>
            <span>SSL</span>
          </div>
        </div>

        {isLocked ? (
          <div role="alert" aria-live="polite" className="mb-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 text-sm">
            <div className="font-bold">Too many failed login attempts</div>
            <div className="mt-1">
              For your security, sign-in is paused. Please wait{" "}
              <span className="font-mono font-extrabold tabular-nums">{formatCountdown(remaining)}</span>{" "}
              before trying again.
            </div>
          </div>
        ) : blockedMessage ? (
          <div role="alert" aria-live="assertive" className="mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
            <div className="flex items-start gap-2.5">
              <svg className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
              <div className="min-w-0">
                <div className="font-bold">Account blocked</div>
                <div className="mt-1 break-words">{blockedMessage}</div>
                <ul className="mt-2 list-disc pl-4 space-y-0.5 text-[13px] text-rose-700">
                  <li>Sign-in and any active sessions are disabled.</li>
                  <li>Transfers, bill payments and account services are unavailable.</li>
                  <li>Only an administrator can restore access.</li>
                </ul>
              </div>
            </div>
          </div>
        ) : error ? (
          <div role="alert" className="mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 text-sm">{error}</div>
        ) : null}
        {info && <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 px-4 py-3 text-sm">{info}</div>}

        <form onSubmit={onSubmit} className="space-y-4 sm:space-y-5">
          <div>
            <label htmlFor="email" className="block text-sm font-semibold text-slate-700 mb-1.5">Email Address</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
              </div>
              <input id="email" type="email" required placeholder="you@example.com" value={email}
                onChange={e=>{ setEmail(e.target.value); if (error) setError(""); if (blockedMessage) setBlockedMessage(""); }} autoComplete="username"
                className="relative z-10 w-full pl-11 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 text-sm font-medium focus:bg-white focus:border-[#012169] focus:ring-4 focus:ring-[#012169]/10 outline-none transition-all duration-200" />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="password" className="block text-sm font-semibold text-slate-700">Password</label>
              <Link
                href={email.trim() ? `/forgot-password?email=${encodeURIComponent(email.trim())}` : "/forgot-password"}
                className="text-xs font-semibold text-[#0047AB] hover:text-[#E31837] hover:underline transition-colors"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 z-20">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
              </div>
              <input id="password" type={showPass ? "text" : "password"} required placeholder="Enter your password" value={password} onChange={e=>{ setPassword(e.target.value); if (blockedMessage) setBlockedMessage(""); }} autoComplete="current-password"
                className="relative z-10 w-full pl-11 pr-12 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 text-sm font-medium focus:bg-white focus:border-[#012169] focus:ring-4 focus:ring-[#012169]/10 outline-none transition-all duration-200" />
              <button
                type="button"
                onClick={() => setShowPass(v => !v)}
                className="absolute inset-y-0 right-0 z-20 pr-3.5 pl-2 flex items-center text-slate-400 hover:text-[#012169] transition-colors cursor-pointer"
                aria-label={showPass ? "Hide password" : "Show password"}
                aria-pressed={showPass}
                title={showPass ? "Hide password" : "Show password"}
              >
                {showPass ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"/></svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                )}
              </button>
            </div>
          </div>
          <button type="submit" disabled={loading || isLocked} className="btn-navy w-full py-3.5 px-4 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed tracking-wide">
            <span>{loading ? "Signing in..." : isLocked ? `Try again in ${formatCountdown(remaining)}` : "Sign in"}</span>
            {loading && <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
          </button>
        </form>

        <div className="flex items-center justify-between mt-6 pt-5 border-t border-slate-100">
          <Link href="/register" className="text-sm font-semibold text-[#0047AB] hover:text-[#E31837] hover:underline transition-colors">Open an account</Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold"><span className="w-1.5 h-1.5 rounded-full bg-[#E31837]"></span>Demo environment</span>
        </div>
      </div>

      {demos.length > 0 && (
        <div className="bg-slate-50/90 border-t border-slate-200/80 px-5 sm:px-9 py-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold tracking-widest text-slate-500 uppercase">Demo Accounts</span>
            <span className="text-[11px] font-semibold text-[#0047AB]">Click to autofill</span>
          </div>
          <div className={compact ? "space-y-2" : "space-y-2.5"}>
            {demos.map((d) => (
              <button key={d.email} type="button" onClick={() => autofill(d)}
                className="w-full flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/90 hover:border-[#012169]/50 hover:bg-blue-50/40 shadow-sm transition-all duration-200 group text-left">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${d.grad} text-white text-xs font-bold flex items-center justify-center shrink-0`}>{d.initials}</div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 group-hover:text-[#012169] truncate">{d.label}</div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5 break-all leading-4">{d.email} / {d.password}</div>
                  </div>
                </div>
                <svg className="w-4 h-4 text-slate-400 group-hover:text-[#E31837] group-hover:translate-x-0.5 transition-all shrink-0 ml-2" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/></svg>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
