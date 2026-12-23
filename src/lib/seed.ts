import { prisma } from "./prisma";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { DEMO_CUSTOMER_PASSWORDS, DEMO_DEFAULT_PRIVILEGED_PASSWORDS, isDemoMode } from "./demo-mode";

type PrivilegedSeed = {
  fullName: string;
  email: string;
  phone: string;
  role: "ADMIN" | "OPERATIONS";
  demoPassword: string;
  envName: "ADMIN_PASSWORD" | "OPS_PASSWORD";
};

// In demo mode (local / explicit DEMO_MODE=true) privileged accounts use the published
// demo passwords. On a public production deployment the well-known defaults are rotated:
// to the password from ADMIN_PASSWORD / OPS_PASSWORD when provided, otherwise to a random
// unguessable password, so nobody can sign in as Admin/Ops with the documented demo values.
async function ensurePrivilegedUser(input: PrivilegedSeed) {
  const envPassword = (process.env[input.envName] || "").trim();
  const demo = isDemoMode();
  const existing = await prisma.user.findUnique({ where: { email: input.email } });

  if (existing) {
    const data: Record<string, unknown> = {};
    if (!existing.emailVerifiedAt) data.emailVerifiedAt = new Date();

    if (!demo) {
      const usesDefault = await bcrypt.compare(input.demoPassword, existing.passwordHash);
      let rotate = usesDefault;
      if (!rotate && envPassword) {
        const alreadyMarker = await prisma.auditLog.findFirst({
          where: { action: "SEED_PRIVILEGED_PASSWORD_ROTATED", entityType: "User", entityId: existing.id },
        });
        if (!alreadyMarker && !(await bcrypt.compare(envPassword, existing.passwordHash))) rotate = true;
      }
      if (rotate) {
        const nextPassword = envPassword || crypto.randomBytes(24).toString("base64url");
        data.passwordHash = await bcrypt.hash(nextPassword, 10);
        data.failedLogins = 0;
        data.lockedUntil = null;
        await prisma.auditLog.create({
          data: {
            actorId: existing.id,
            actorRole: existing.role,
            action: "SEED_PRIVILEGED_PASSWORD_ROTATED",
            entityType: "User",
            entityId: existing.id,
            details: JSON.stringify({ email: existing.email, source: envPassword ? "ENV" : "RANDOM" }),
          },
        });
      }
    }

    if (Object.keys(data).length === 0) return existing;
    return prisma.user.update({ where: { id: existing.id }, data });
  }

  const password = demo ? input.demoPassword : envPassword || crypto.randomBytes(24).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 10);
  const created = await prisma.user.create({
    data: {
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      passwordHash,
      role: input.role,
      emailVerifiedAt: new Date(),
    },
  });
  if (!demo) {
    await prisma.auditLog.create({
      data: {
        actorId: created.id,
        actorRole: created.role,
        action: "SEED_PRIVILEGED_PASSWORD_ROTATED",
        entityType: "User",
        entityId: created.id,
        details: JSON.stringify({ email: created.email, source: envPassword ? "ENV" : "RANDOM" }),
      },
    });
  }
  return created;
}

async function ensureCustomer(input: { fullName: string; email: string; phone: string; cnic: string; dob: Date; address: string; password: string }) {
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) {
    // Demo accounts are pre-verified so existing credentials keep working.
    if (!exists.emailVerifiedAt) {
      return prisma.user.update({ where: { id: exists.id }, data: { emailVerifiedAt: new Date() } });
    }
    return exists;
  }
  const passwordHash = await bcrypt.hash(input.password, 10);
  return prisma.user.create({
    data: {
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      cnic: input.cnic,
      dob: input.dob,
      address: input.address,
      passwordHash,
      role: "CUSTOMER",
      emailVerifiedAt: new Date(),
    },
  });
}

export async function seedDemoData() {
  const admin = await ensurePrivilegedUser({
    fullName: "System Admin",
    email: "admin@dbs.pk",
    phone: "03000000001",
    role: "ADMIN",
    demoPassword: DEMO_DEFAULT_PRIVILEGED_PASSWORDS.admin,
    envName: "ADMIN_PASSWORD",
  });
  const ops = await ensurePrivilegedUser({
    fullName: "Operations Officer",
    email: "ops@dbs.pk",
    phone: "03000000002",
    role: "OPERATIONS",
    demoPassword: DEMO_DEFAULT_PRIVILEGED_PASSWORDS.ops,
    envName: "OPS_PASSWORD",
  });
  const ali = await ensureCustomer({ fullName: "Ali Khan", email: "ali@dbs.pk", phone: "03001234567", cnic: "3520112345671", dob: new Date("2000-01-15"), address: "House 12, Gulberg, Lahore", password: DEMO_CUSTOMER_PASSWORDS.ali });
  const sara = await ensureCustomer({ fullName: "Sara Ahmed", email: "sara@dbs.pk", phone: "03007654321", cnic: "3520298765432", dob: new Date("1999-05-20"), address: "Flat 4, DHA, Karachi", password: DEMO_CUSTOMER_PASSWORDS.sara });

  const acct1 = await prisma.cbsAccount.findUnique({ where: { accountNumber: "PKDBS1000000001" } });
  const aliAcct = acct1 || await prisma.cbsAccount.create({ data: { accountNumber: "PKDBS1000000001", customerId: "CBS-CUST-1001", userId: ali.id, accountType: "SAVINGS", currency: "PKR", balance: 15000000, availableBalance: 15000000, status: "ACTIVE" } });
  if (!aliAcct.userId) await prisma.cbsAccount.update({ where: { id: aliAcct.id }, data: { userId: ali.id } });

  const acct2 = await prisma.cbsAccount.findUnique({ where: { accountNumber: "PKDBS2000000001" } });
  const saraAcct = acct2 || await prisma.cbsAccount.create({ data: { accountNumber: "PKDBS2000000001", customerId: "CBS-CUST-2001", userId: sara.id, accountType: "CURRENT", currency: "PKR", balance: 25000000, availableBalance: 25000000, status: "ACTIVE" } });
  if (!saraAcct.userId) await prisma.cbsAccount.update({ where: { id: saraAcct.id }, data: { userId: sara.id } });

  const app1 = await prisma.accountApplication.findUnique({ where: { applicationNo: "APP-2026-0001" } });
  if (!app1) await prisma.accountApplication.create({ data: { applicationNo: "APP-2026-0001", userId: ali.id, accountType: "SAVINGS", fullName: ali.fullName, cnic: ali.cnic!, dob: ali.dob!, phone: ali.phone!, email: ali.email, address: ali.address!, status: "ACTIVE", kycStatus: "VERIFIED", kycReference: "KYC-SEED-ALI", kycCheckedAt: new Date(), cbsCustomerId: aliAcct.customerId, cbsAccountId: aliAcct.id, accountNumber: aliAcct.accountNumber, submittedAt: new Date(), decidedAt: new Date(), activatedAt: new Date() } });
  const app2 = await prisma.accountApplication.findUnique({ where: { applicationNo: "APP-2026-0002" } });
  if (!app2) await prisma.accountApplication.create({ data: { applicationNo: "APP-2026-0002", userId: sara.id, accountType: "CURRENT", fullName: sara.fullName, cnic: sara.cnic!, dob: sara.dob!, phone: sara.phone!, email: sara.email, address: sara.address!, status: "ACTIVE", kycStatus: "VERIFIED", kycReference: "KYC-SEED-SARA", kycCheckedAt: new Date(), cbsCustomerId: saraAcct.customerId, cbsAccountId: saraAcct.id, accountNumber: saraAcct.accountNumber, submittedAt: new Date(), decidedAt: new Date(), activatedAt: new Date() } });

  // Normalize older approved applications (status ACCOUNT_CREATED) whose mock CBS account is already active.
  const legacyApproved = await prisma.accountApplication.findMany({
    where: { status: { in: ["ACCOUNT_CREATED", "APPROVED"] }, accountNumber: { not: null }, cbsAccountId: { not: null } },
    select: { id: true, status: true, cbsAccountId: true, decidedAt: true, activatedAt: true },
  });
  for (const legacy of legacyApproved) {
    const acct = await prisma.cbsAccount.findUnique({ where: { id: legacy.cbsAccountId! } });
    if (acct && acct.status === "ACTIVE") {
      const now = new Date();
      await prisma.$transaction([
        prisma.accountApplication.update({
          where: { id: legacy.id },
          data: { status: "ACTIVE", cbsCustomerId: acct.customerId, decidedAt: legacy.decidedAt ?? now, activatedAt: legacy.activatedAt ?? now },
        }),
        prisma.applicationStatusHistory.create({
          data: {
            applicationId: legacy.id,
            fromStatus: legacy.status,
            toStatus: "ACTIVE",
            note: `Existing active mock CBS account ${acct.accountNumber} confirmed active.`,
          },
        }),
      ]);
    }
  }

  const b1 = await prisma.beneficiary.findFirst({ where: { userId: ali.id, accountNumber: saraAcct.accountNumber } });
  if (!b1) await prisma.beneficiary.create({ data: { userId: ali.id, nickname: "Sara Ahmed", accountNumber: saraAcct.accountNumber, accountTitle: "Sara Ahmed", bankName: "DBS Bank (Same Bank)", cbsAccountId: saraAcct.id, status: "ACTIVE" } });
  const b2 = await prisma.beneficiary.findFirst({ where: { userId: sara.id, accountNumber: aliAcct.accountNumber } });
  if (!b2) await prisma.beneficiary.create({ data: { userId: sara.id, nickname: "Ali Khan", accountNumber: aliAcct.accountNumber, accountTitle: "Ali Khan", bankName: "DBS Bank (Same Bank)", cbsAccountId: aliAcct.id, status: "ACTIVE" } });

  const existingSeedLog = await prisma.auditLog.findFirst({ where: { action: "DEMO_SEEDED" } });
  if (!existingSeedLog) await prisma.auditLog.create({ data: { actorId: admin.id, actorRole: "ADMIN", action: "DEMO_SEEDED", entityType: "System", details: JSON.stringify({ ali: ali.email, sara: sara.email }) } });
  return { seeded: true };
}
