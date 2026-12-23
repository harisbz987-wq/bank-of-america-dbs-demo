"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type User = { id: string; email: string; fullName: string; role: string; avatarUrl?: string | null };
const navByRole: Record<string, { href: string; label: string; icon: string }[]> = {
  CUSTOMER: [
    { href: "/dashboard", label: "Accounts overview", icon: "M3 10.5 12 3l9 7.5V21H3V10.5Z" },
    { href: "/transactions", label: "Transactions", icon: "M4 7h16M4 12h16M4 17h10M18 15l3 3-3 3" },
    { href: "/transfers", label: "Pay & transfer", icon: "M7 7h14l-4-4m4 14H3l4 4" },
    { href: "/bills", label: "Bill payment", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6" },
    { href: "/beneficiaries", label: "Beneficiaries", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 14v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
    { href: "/profile", label: "My profile", icon: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" },
    { href: "/notifications", label: "Notifications", icon: "M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0" },
  ],
  OPERATIONS: [
    { href: "/dashboard", label: "Overview", icon: "M3 10.5 12 3l9 7.5V21H3V10.5Z" },
    { href: "/ops", label: "Applications", icon: "M9 12h6m-6 4h6M7 3h7l5 5v13H7z" },
    { href: "/admin/transactions", label: "Transactions", icon: "M4 7h16M4 12h16M4 17h10M18 15l3 3-3 3" },
    { href: "/admin/disputes", label: "Disputes", icon: "M12 9v4m0 4h.01M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" },
    { href: "/notifications", label: "Notifications", icon: "M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0" },
  ],
  ADMIN: [
    { href: "/dashboard", label: "Overview", icon: "M3 10.5 12 3l9 7.5V21H3V10.5Z" },
    { href: "/ops", label: "Applications", icon: "M9 12h6m-6 4h6M7 3h7l5 5v13H7z" },
    { href: "/admin/accounts", label: "Accounts", icon: "M3 7h18v10H3V7Zm3 3h4m4 4h2" },
    { href: "/admin/transactions", label: "Transactions", icon: "M4 7h16M4 12h16M4 17h10M18 15l3 3-3 3" },
    { href: "/admin/disputes", label: "Disputes", icon: "M12 9v4m0 4h.01M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" },
    { href: "/admin/users", label: "Users", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 14v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
    { href: "/admin/audit", label: "Audit logs", icon: "M12 3v18M3 12h18" },
    { href: "/notifications", label: "Notifications", icon: "M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0" },
  ],
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function DashboardShell({ user, children, title, subtitle, actions }: { user: User; children: React.ReactNode; title: string; subtitle?: string; actions?: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(user.avatarUrl || null);
  const nav = navByRole[user.role] || navByRole.CUSTOMER;

  useEffect(() => { setPhotoUrl(user.avatarUrl || null); }, [user.avatarUrl]);

  const initials = user.fullName.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }
  return (
    <div className="min-h-screen bg-[#F4F6FA] text-slate-900">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:bg-white focus:text-[#012169] focus:px-4 focus:py-2 focus:rounded-lg focus:shadow-lg focus:font-bold">
        Skip to main content
      </a>
      <div className="bg-mesh" />
      <div className="bg-grid" />
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/80">
        <div className="min-h-[64px] sm:h-[76px] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <button
              type="button"
              className="md:hidden inline-flex items-center justify-center w-10 h-10 border border-slate-200 rounded-xl text-slate-700 bg-white shrink-0"
              onClick={()=>setOpen(v=>!v)}
              aria-expanded={open}
              aria-controls="app-sidebar"
              aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            </button>
            <Link href="/dashboard" className="flex items-center gap-2 sm:gap-3 no-underline hover:no-underline min-w-0">
              <div className="w-11 h-9 flex items-center justify-center shrink-0">
                <svg viewBox="0 0 64 40" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full drop-shadow-sm">
                  <path d="M4 13C14 8.5 24 6.5 34 9.5L29 13.5C20 11 12 12.5 4 16.5V13Z" fill="#012169"/>
                  <path d="M8 20C17 15.8 25 14.5 34 17L29 21C21.5 18.8 14.5 19.8 8 23.5V20Z" fill="#012169"/>
                  <path d="M29 9.5C39 4.5 50 3 60 6.5L56 10.5C47 7.5 38 9 29 13.5V9.5Z" fill="#E31837"/>
                  <path d="M25 16.5C36 11.2 48 9.8 59 13.5L54.5 17.5C45 14.2 35.5 15.5 25 20.5V16.5Z" fill="#E31837"/>
                  <path d="M20 24C32 18.2 46 17 58 21L53 25C42.5 21.5 31 22.8 20 28V24Z" fill="#E31837"/>
                  <path d="M12 28.5C22 24.5 33 23.8 44 26.8L39.5 31C30 28.5 21 29.2 12 32.5V28.5Z" fill="#012169"/>
                  <path d="M23 34C32 30.8 42 30.8 51 33.8L46.5 37.5C39 35 31 35 23 37.5V34Z" fill="#012169"/>
                </svg>
              </div>
              <div className="leading-none min-w-0">
                <div className="text-[16px] sm:text-[20px] font-extrabold tracking-tight text-[#012169] leading-none truncate">Bank of America</div>
                <div className="hidden sm:block text-[10px] text-slate-500 mt-1 tracking-[0.06em] uppercase">Digital Banking Service</div>
              </div>
            </Link>
          </div>
          <div className="flex items-center gap-3 md:gap-5">
            <div className="hidden sm:block text-right">
              <div className="text-sm font-bold text-slate-900">{user.fullName}</div>
              <div className="text-xs text-slate-500">{user.role === 'CUSTOMER' ? 'Personal banking' : user.role === 'OPERATIONS' ? 'Operations' : 'Administrator'}</div>
            </div>
            {photoUrl ? (
              <img src={photoUrl} alt={user.fullName} onError={()=>setPhotoUrl(null)} className="w-9 h-9 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0" />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#012169] to-[#0047AB] text-white grid place-items-center font-bold text-xs shadow-sm shrink-0">
                {initials}
              </div>
            )}
            <button onClick={logout} className="hidden md:inline-flex btn btn-secondary min-h-[40px] px-4">Sign out</button>
          </div>
        </div>
      </header>

      <div className="flex">
        {open && <button className="fixed inset-0 bg-slate-900/20 z-20 md:hidden" aria-label="Close menu" onClick={()=>setOpen(false)} />}
        <aside id="app-sidebar" className={`w-[85vw] max-w-[290px] md:w-[290px] bg-white/80 backdrop-blur-sm border-r border-slate-200/80 min-h-[calc(100vh-64px)] sm:min-h-[calc(100vh-76px)] overflow-y-auto overscroll-contain ${open ? 'fixed top-[64px] sm:top-[76px] left-0 bottom-0 z-30 block shadow-xl' : 'hidden'} md:block md:sticky md:top-[76px] md:self-start`}>
          <div className="p-5">
            <div className="px-3 pb-3 mb-2 border-b border-slate-200">
              <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">Menu</div>
            </div>
            <nav className="space-y-1.5" aria-label="Main navigation">
              {nav.map((item) => {
                const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={()=>setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`nav-link flex items-center gap-3 px-3 py-3 rounded-xl text-[14px] font-semibold no-underline hover:no-underline transition-all border ${active ? 'nav-link-active shadow-[0_8px_20px_-6px_rgba(1,33,105,0.45)]' : ''}`}
                  >
                    <span><Icon d={item.icon} /></span>
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="mt-6 pt-4 border-t border-slate-200 md:hidden">
              <button onClick={logout} className="w-full btn btn-secondary min-h-[42px]">Sign out</button>
            </div>

            <div className="mt-6 px-1 text-[11px] text-slate-500 leading-5">
              Demo environment. No real banking services are connected.
            </div>
          </div>
        </aside>

        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0">
          <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-5 sm:mb-7">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#0047AB] mb-2">Bank of America Digital Banking</p>
                <h1 className="text-[26px] sm:text-[34px] leading-[1.15] font-extrabold text-[#012169] m-0 tracking-[-0.02em]">{title}</h1>
                {subtitle && <p className="text-slate-500 mt-2 text-[14px] sm:text-[15px] max-w-3xl">{subtitle}</p>}
              </div>
              {actions && <div className="page-actions flex gap-3 shrink-0 flex-wrap w-full sm:w-auto">{actions}</div>}
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}