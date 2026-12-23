import LoginCard from "@/components/LoginCard";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { demoAccounts } from "@/lib/demo-mode";
import { redirect } from "next/navigation";

// Demo accounts are decided per request from the runtime DEMO_MODE flag, never baked in at build time.
export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");
  const demos = demoAccounts();
  return (
    <div className="font-sans text-slate-900 antialiased min-h-screen flex flex-col selection:bg-blue-100 selection:text-[#012169] relative">
      <div className="bg-mesh" />
      <div className="bg-grid" />

      <header className="sticky top-0 z-50 bg-white/85 backdrop-blur-md border-b border-slate-200/80 transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 sm:gap-3.5 min-w-0 group focus:outline-none hover:no-underline">
            <div className="w-10 sm:w-12 h-8 sm:h-9 flex items-center justify-center group-hover:scale-105 transition-transform duration-200 shrink-0">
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
            <div className="flex flex-col min-w-0">
              <span className="text-base sm:text-xl font-extrabold tracking-tight text-[#012169] leading-none whitespace-nowrap">Bank of America</span>
              <span className="hidden sm:block text-[11px] font-semibold text-slate-500 mt-1 tracking-wider uppercase">Online Banking</span>
            </div>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-3.5 shrink-0">
            <Link href="/login" className="px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-[#012169] bg-white hover:bg-blue-50/70 border border-slate-300/90 hover:border-[#012169]/40 shadow-sm transition-all duration-200 tracking-tight no-underline whitespace-nowrap">Sign in</Link>
            <Link href="/register" className="btn-crimson px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white flex items-center gap-1.5 tracking-tight no-underline hover:text-white whitespace-nowrap">
              <span className="sm:hidden">Sign up</span>
              <span className="hidden sm:inline">Open an account</span>
              <svg className="w-4 h-4 hidden sm:inline" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center py-8 sm:py-16 lg:py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 lg:gap-14 items-center">
          <div className="lg:col-span-7 space-y-6 sm:space-y-8 pr-0 lg:pr-10">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white border border-slate-200/90 text-[#012169] text-xs font-bold tracking-widest uppercase shadow-sm">
              <span className="w-2 h-2 rounded-full bg-[#E31837]"></span>
              Bank of America • Personal Banking
            </div>
            <div className="space-y-4 sm:space-y-6">
              <h1 className="text-3xl sm:text-5xl lg:text-[3.85rem] font-extrabold text-[#012169] tracking-tight leading-[1.1]">
                Banking built for <br className="hidden sm:inline" />
                <span className="text-gradient">everyday confidence.</span>
              </h1>
              <p className="text-sm sm:text-lg text-slate-600 max-w-xl leading-relaxed font-normal">
                Open an account, manage beneficiaries, and transfer money seamlessly with Bank of America’s trusted, secure, and effortless digital banking platform.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4 pt-1 sm:pt-2">
              <Link href="/register" className="btn-crimson w-full sm:w-auto justify-center px-5 sm:px-7 py-3 sm:py-3.5 rounded-xl text-sm font-bold text-white flex items-center gap-2.5 tracking-wide no-underline hover:text-white">
                <span>Open an account</span>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
              </Link>
              <Link href="/login" className="w-full sm:w-auto text-center px-5 sm:px-7 py-3 sm:py-3.5 rounded-xl text-sm font-bold text-[#012169] bg-white hover:bg-slate-50 border border-slate-300 hover:border-[#012169] shadow-sm hover:shadow-md transition-all duration-200 tracking-wide no-underline">
                Sign in to Online Banking
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 sm:gap-6 pt-2 sm:pt-4 text-xs font-semibold text-slate-500">
              <div className="flex items-center gap-2"><svg className="w-4 h-4 text-[#012169]" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/></svg><span>Secure verification</span></div>
              <div className="flex items-center gap-2"><svg className="w-4 h-4 text-[#E31837]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg><span>256-bit style encryption</span></div>
              <div className="flex items-center gap-2"><svg className="w-4 h-4 text-[#0047AB]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z"/></svg><span>24/7 fraud monitoring (demo)</span></div>
            </div>
          </div>
          <div className="lg:col-span-5 w-full max-w-md mx-auto lg:max-w-none">
            <LoginCard compact demoAccounts={demos} />
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-5 px-4 text-center text-xs text-slate-500 border-t border-slate-200/70 bg-white/50">
        <p>© 2026 Digital Banking Service (Demo). University project. Not a real bank.</p>
      </footer>
    </div>
  );
}