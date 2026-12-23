// Central switch for demo-only shortcuts (published demo credentials, on-screen OTPs).
// Local development defaults to demo mode; production defaults to OFF and must opt in
// explicitly with DEMO_MODE=true (e.g. for a controlled university demonstration).
export function isDemoMode(): boolean {
  const raw = (process.env.DEMO_MODE || "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(raw)) return true;
  if (["false", "0", "no", "off"].includes(raw)) return false;
  return process.env.NODE_ENV !== "production";
}

export type DemoAccount = {
  label: string;
  email: string;
  password: string;
  initials: string;
  grad: string;
};

// Built on the server and passed to the login card only when demo mode is enabled.
// Keeping this out of client modules means demo passwords are not shipped in the
// public login page bundle when the site runs in secure (non-demo) mode.
export function demoAccounts(): DemoAccount[] {
  if (!isDemoMode()) return [];
  return [
    { label: "Ali (Customer)", email: "ali@dbs.pk", password: "Ali@12345", initials: "AL", grad: "from-[#012169] to-[#0047AB]" },
    { label: "Sara (Customer)", email: "sara@dbs.pk", password: "Sara@12345", initials: "SR", grad: "from-[#E31837] to-[#B8102A]" },
    { label: "Operations", email: "ops@dbs.pk", password: "Ops@12345", initials: "OP", grad: "from-slate-700 to-slate-900" },
    { label: "Admin", email: "admin@dbs.pk", password: "Admin@123", initials: "AD", grad: "from-[#0047AB] to-[#012169]" },
  ];
}

export const DEMO_DEFAULT_PRIVILEGED_PASSWORDS = {
  admin: "Admin@123",
  ops: "Ops@12345",
} as const;

export const DEMO_CUSTOMER_PASSWORDS = {
  ali: "Ali@12345",
  sara: "Sara@12345",
} as const;
