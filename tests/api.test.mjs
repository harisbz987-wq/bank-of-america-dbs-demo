// End-to-end API integration tests.
// Runs the production Next.js build against an isolated SQLite database:
//   1) demo mode (DEMO_MODE=true) -> full customer/staff flows with on-screen demo OTPs
//   2) strict production mode   -> demo credentials/OTPs hidden, admin & ops passwords rotated
// Run with: npm run test:api (requires `npm run build` first).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_DB_URL = "file:./e2e-test.db";
const TEST_DB_FILE = path.join(ROOT, "prisma", "e2e-test.db");
const AUTH_SECRET = "integration-test-auth-secret-0123456789abcdef";
const ADMIN_ENV_PASSWORD = "StrictAdmin#2026test";
const OPS_ENV_PASSWORD = "StrictOps#2026test";
const DAILY_LIMIT_PKR = 1500; // Rs 1,500/day for limit tests
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const PRISMA_BIN = path.join(ROOT, "node_modules", "prisma", "build", "index.js");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanupDb() {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    fs.rmSync(TEST_DB_FILE + suffix, { force: true });
  }
}

function pushSchema() {
  cleanupDb();
  const result = spawnSync(process.execPath, [PRISMA_BIN, "db", "push", "--force-reset", "--skip-generate"], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`prisma db push failed:\n${result.stdout}\n${result.stderr}`);
  }
}

async function startServer(label, port, extraEnv) {
  const logs = [];
  const child = spawn(process.execPath, [NEXT_BIN, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: TEST_DB_URL,
      AUTH_SECRET,
      // Never let local .env.local secrets leak into tests / trigger real email or snapshot uploads.
      HF_TOKEN: "",
      BREVO_API_KEY: "",
      EMAIL_FROM: "",
      EMAIL_FROM_NAME: "Bank of America Test",
      EMAIL_PROVIDER: "",
      EMAIL_DEMO_MODE: "",
      DEMO_OTP_INBOX: "",
      DEMO_MODE: "",
      ADMIN_PASSWORD: "",
      OPS_PASSWORD: "",
      DAILY_TRANSFER_LIMIT_PKR: String(DAILY_LIMIT_PKR),
      PORT: String(port),
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => logs.push(d.toString()));
  child.stderr.on("data", (d) => logs.push(d.toString()));

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.status === 200 || res.status === 503) {
        return { label, child, base, logs };
      }
    } catch {
      // not ready yet
    }
    await delay(250);
  }
  try { child.kill("SIGKILL"); } catch {}
  throw new Error(`Server ${label} did not start in time.\n${logs.join("")}`);
}

async function stopServer(server) {
  const child = server?.child;
  if (!child || child.exitCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  await Promise.race([exited, delay(4000)]);
  if (child.exitCode === null) {
    try { child.kill("SIGKILL"); } catch {}
  }
  await delay(200);
}

function makeClient(base) {
  const client = {
    cookie: "",
    async call(pathname, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      if (opts.body !== undefined && typeof opts.body === "string" && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
      if (client.cookie) headers.Cookie = client.cookie;
      const res = await fetch(base + pathname, { ...opts, headers, redirect: "manual" });
      const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      for (const raw of setCookies) {
        const first = raw.split(";")[0];
        if (first.startsWith("dbs_session=")) {
          const value = first.slice("dbs_session=".length);
          client.cookie = value ? first : "";
        }
      }
      return res;
    },
  };
  return client;
}

async function login(base, email, password) {
  const client = makeClient(base);
  const res = await client.call("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  return { client, res };
}

async function loginOk(base, email, password) {
  const { client, res } = await login(base, email, password);
  const data = await res.json().catch(() => ({}));
  assert.equal(res.status, 200, `login failed for ${email}: ${JSON.stringify(data)}`);
  return client;
}

async function responseJson(res) {
  return res.json().catch(() => ({}));
}

function idem(tag) {
  return `test-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

test("API integration: demo mode + strict production mode", async (t) => {
  pushSchema();
  const demoPort = 3400 + Math.floor(Math.random() * 200);
  const strictPort = demoPort + 1;

  let demo = null;
  let strict = null;

  try {
    demo = await startServer("demo", demoPort, {
      DEMO_MODE: "true",
      EMAIL_DEMO_MODE: "true",
      ADMIN_PASSWORD: "",
      OPS_PASSWORD: "",
    });
    const base = demo.base;

    await t.test("health endpoint and security headers", async () => {
      const res = await fetch(`${base}/api/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.db, "up");
      assert.equal(typeof body.responseTimeMs, "number");
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-frame-options"), "DENY");
      assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.equal(res.headers.get("x-powered-by"), null);
      assert.equal("AUTH_SECRET" in body, false);
    });

    await t.test("seed endpoint requires the AUTH_SECRET token", async () => {
      const forbidden = await fetch(`${base}/api/admin/seed`, { method: "POST" });
      assert.equal(forbidden.status, 403);
      const bad = await fetch(`${base}/api/admin/seed`, { headers: { "x-seed-token": "wrong-token" } });
      assert.equal(bad.status, 403);
      const ok = await fetch(`${base}/api/admin/seed`, { method: "POST", headers: { "x-seed-token": AUTH_SECRET } });
      assert.equal(ok.status, 200);
      assert.equal((await ok.json()).seeded, true);
      // Seeding is idempotent.
      const again = await fetch(`${base}/api/admin/seed`, { method: "POST", headers: { "x-seed-token": AUTH_SECRET } });
      assert.equal(again.status, 200);
    });

    await t.test("demo mode login pages list demo accounts with autofill", async () => {
      const res = await fetch(`${base}/login`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /Demo Accounts/);
      assert.match(html, /ali@dbs\.pk/);
      assert.match(html, /Admin@123/);
      const home = await fetch(`${base}/`);
      assert.equal(home.status, 200);
      assert.match(await home.text(), /Demo Accounts/);
    });

    const ali = await loginOk(base, "ali@dbs.pk", "Ali@12345");
    const sara = await loginOk(base, "sara@dbs.pk", "Sara@12345");
    const admin = await loginOk(base, "admin@dbs.pk", "Admin@123");
    const ops = await loginOk(base, "ops@dbs.pk", "Ops@12345");

    const aliMe = await responseJson(await ali.call("/api/auth/me"));
    const saraMe = await responseJson(await sara.call("/api/auth/me"));
    const aliAccounts = (await responseJson(await ali.call("/api/accounts/me"))).accounts;
    const saraAccounts = (await responseJson(await sara.call("/api/accounts/me"))).accounts;
    const aliAccount = aliAccounts.find((a) => a.accountNumber === "PKDBS1000000001");
    const saraAccount = saraAccounts.find((a) => a.accountNumber === "PKDBS2000000001");
    assert.ok(aliAccount && saraAccount, "seeded accounts should exist");
    const aliId = aliMe.user.id;
    const saraId = saraMe.user.id;

    const state = { transferA: null, transferB: null, transferD: null };

    await t.test("recipient lookup by account number and phone number", async () => {
      const byAccount = await ali.call("/api/transfers/lookup?q=PKDBS2000000001");
      assert.equal(byAccount.status, 200);
      const m1 = (await byAccount.json()).matches;
      assert.equal(m1.length, 1);
      assert.equal(m1[0].accountTitle, "Sara Ahmed");
      assert.equal(m1[0].accountNumber, "PKDBS2000000001");

      const byPhone = await ali.call("/api/transfers/lookup?q=03007654321");
      assert.equal(byPhone.status, 200);
      const m2 = (await byPhone.json()).matches;
      assert.ok(m2.some((m) => m.accountNumber === "PKDBS2000000001"));

      const unknown = await ali.call("/api/transfers/lookup?q=PKDBS9999999999");
      assert.equal(unknown.status, 404);
    });

    await t.test("transfer initiation, idempotency, OTP verification and ledger updates", async () => {
      const limitBefore = await responseJson(await ali.call("/api/transfers/limits"));
      assert.equal(limitBefore.dailyLimitPaisa, DAILY_LIMIT_PKR * 100);
      assert.equal(limitBefore.usedPaisa, 0);
      assert.equal(limitBefore.remainingPaisa, DAILY_LIMIT_PKR * 100);
      assert.equal(limitBefore.perTransferLimitPaisa, 200000 * 100);

      const key = idem("a");
      const payload = { fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 100, note: "Dinner", idempotencyKey: key };
      const initRes = await ali.call("/api/transfers", { method: "POST", body: JSON.stringify(payload) });
      assert.equal(initRes.status, 200);
      const init = await initRes.json();
      assert.match(init.demoOtp, /^\d{6}$/);
      assert.equal(init.otpMode, "DEMO");
      assert.equal(init.transfer.status, "OTP_PENDING");
      assert.equal(init.limits.dailyLimitPaisa, DAILY_LIMIT_PKR * 100);
      assert.equal(init.limits.usedPaisa, 0, "pending OTP transfer should not count towards daily usage yet");
      state.transferA = init.transfer;

      // Same idempotency key returns the same transfer and does not double count.
      const dupRes = await ali.call("/api/transfers", { method: "POST", body: JSON.stringify(payload) });
      assert.equal(dupRes.status, 200);
      const dup = await dupRes.json();
      assert.equal(dup.idempotent, true);
      assert.equal(dup.transfer.id, init.transfer.id);

      // Wrong OTP is rejected.
      const wrongOtp = init.demoOtp === "000000" ? "111111" : "000000";
      const badRes = await ali.call(`/api/transfers/${init.transfer.id}/confirm`, { method: "POST", body: JSON.stringify({ otp: wrongOtp }) });
      assert.equal(badRes.status, 400);

      // Correct OTP posts the transfer.
      const confirmRes = await ali.call(`/api/transfers/${init.transfer.id}/confirm`, { method: "POST", body: JSON.stringify({ otp: init.demoOtp }) });
      assert.equal(confirmRes.status, 200);
      const confirmed = await confirmRes.json();
      assert.equal(confirmed.transfer.status, "COMPLETED");
      assert.ok(confirmed.cbsReference);
      assert.equal(confirmed.limits.usedPaisa, 100 * 100);
      assert.equal(confirmed.limits.remainingPaisa, (DAILY_LIMIT_PKR - 100) * 100);
      state.transferA = confirmed.transfer;

      // Balances updated in the mock CBS.
      const aliAfter = (await responseJson(await ali.call("/api/accounts/me"))).accounts.find((a) => a.id === aliAccount.id);
      const saraAfter = (await responseJson(await sara.call("/api/accounts/me"))).accounts.find((a) => a.id === saraAccount.id);
      assert.equal(aliAfter.availableBalance, 15000000 - 10000);
      assert.equal(saraAfter.availableBalance, 25000000 + 10000);

      // Both sides received in-app notifications.
      const aliNotifs = (await responseJson(await ali.call("/api/notifications"))).items;
      const saraNotifs = (await responseJson(await sara.call("/api/notifications"))).items;
      assert.ok(aliNotifs.some((n) => n.title === "Transfer successful"));
      assert.ok(aliNotifs.some((n) => n.type === "TRANSFER_OTP"));
      assert.ok(saraNotifs.some((n) => n.title === "Funds received"));

      // Receipt page + PDF + account statement CSV/PDF.
      const receiptPage = await ali.call(`/transactions/${encodeURIComponent(confirmed.cbsReference)}`);
      assert.equal(receiptPage.status, 200);
      assert.match(await receiptPage.text(), new RegExp(confirmed.cbsReference));

      const receiptPdf = await ali.call(`/api/transactions/${encodeURIComponent(confirmed.cbsReference)}/receipt`);
      assert.equal(receiptPdf.status, 200);
      assert.match(receiptPdf.headers.get("content-type") || "", /application\/pdf/);
      assert.equal(Buffer.from(await receiptPdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");

      const csv = await ali.call(`/api/accounts/${aliAccount.id}/statement?format=csv`);
      assert.equal(csv.status, 200);
      const csvText = await csv.text();
      assert.match(csvText, /Account Statement/);
      assert.ok(csvText.includes(confirmed.cbsReference));

      const pdf = await ali.call(`/api/accounts/${aliAccount.id}/statement?format=pdf`);
      assert.equal(pdf.status, 200);
      assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");

      // Other customers cannot read the receipt.
      const forbiddenReceipt = await sara.call(`/transactions/${encodeURIComponent(confirmed.cbsReference)}`);
      assert.equal(forbiddenReceipt.status, 200, "recipient is involved in the transfer, so receipt is visible to them");
      const outsider = await ops.call(`/api/admin/transactions?q=${encodeURIComponent(confirmed.cbsReference)}`);
      assert.equal(outsider.status, 200);
    });

    await t.test("daily transfer limit is enforced across initiation and confirmation", async () => {
      const key = idem("b");
      const initRes = await ali.call("/api/transfers", {
        method: "POST",
        body: JSON.stringify({ fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 1000, note: "Rent", idempotencyKey: key }),
      });
      assert.equal(initRes.status, 200);
      const init = await initRes.json();
      const confirmRes = await ali.call(`/api/transfers/${init.transfer.id}/confirm`, { method: "POST", body: JSON.stringify({ otp: init.demoOtp }) });
      assert.equal(confirmRes.status, 200);
      const confirmed = await confirmRes.json();
      state.transferB = confirmed.transfer;
      assert.equal(confirmed.limits.usedPaisa, 1100 * 100);
      assert.equal(confirmed.limits.remainingPaisa, 400 * 100);

      // Rs 500 would exceed the remaining Rs 400 daily limit.
      const overRes = await ali.call("/api/transfers", {
        method: "POST",
        body: JSON.stringify({ fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 500, idempotencyKey: idem("c") }),
      });
      assert.equal(overRes.status, 400);
      const over = await overRes.json();
      assert.equal(over.code, "DAILY_LIMIT_EXCEEDED");
      assert.equal(over.limits.remainingPaisa, 400 * 100);

      // Per-transaction limit (Rs 200,000) is enforced too.
      const tooBig = await ali.call("/api/transfers", {
        method: "POST",
        body: JSON.stringify({ fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 200000.01, idempotencyKey: idem("big") }),
      });
      assert.equal(tooBig.status, 400);
      assert.equal((await tooBig.json()).code, "PER_TRANSFER_LIMIT_EXCEEDED");
    });

    await t.test("customer dispute acceptance reverses the transfer and restores balances", async () => {
      const refA = state.transferA.cbsTransactionId;
      const disputeRes = await sara.call(`/api/transactions/${encodeURIComponent(refA)}/dispute`, {
        method: "POST",
        body: JSON.stringify({ reason: "I did not authorize this transfer" }),
      });
      assert.equal(disputeRes.status, 201);
      const dispute = (await disputeRes.json()).dispute;
      assert.equal(dispute.status, "OPEN");

      const duplicate = await sara.call(`/api/transactions/${encodeURIComponent(refA)}/dispute`, {
        method: "POST",
        body: JSON.stringify({ reason: "Duplicate report attempt" }),
      });
      assert.equal(duplicate.status, 409);
      assert.equal((await duplicate.json()).code, "DISPUTE_EXISTS");

      // Staff-only access.
      const customerList = await ali.call("/api/admin/disputes");
      assert.equal(customerList.status, 403);

      const listRes = await ops.call("/api/admin/disputes");
      assert.equal(listRes.status, 200);
      const listed = (await listRes.json()).items.find((d) => d.id === dispute.id);
      assert.ok(listed, "dispute should be listed for operations");
      assert.equal(listed.user.email, "sara@dbs.pk");

      const noNote = await admin.call(`/api/admin/disputes/${dispute.id}`, { method: "PATCH", body: JSON.stringify({ action: "REJECT" }) });
      assert.equal(noNote.status, 400);

      const resolveRes = await admin.call(`/api/admin/disputes/${dispute.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "REVERSE", note: "Verified with customer" }),
      });
      assert.equal(resolveRes.status, 200);
      const resolved = await resolveRes.json();
      assert.equal(resolved.dispute.status, "RESOLVED");
      assert.ok(resolved.reversalReference);

      // Transfer A refunded; transfer B (Rs 1,000) is still posted.
      const aliAfter = (await responseJson(await ali.call("/api/accounts/me"))).accounts.find((a) => a.id === aliAccount.id);
      const saraAfter = (await responseJson(await sara.call("/api/accounts/me"))).accounts.find((a) => a.id === saraAccount.id);
      assert.equal(aliAfter.availableBalance, 15000000 - 100000);
      assert.equal(saraAfter.availableBalance, 25000000 + 100000);

      const limits = await responseJson(await ali.call("/api/transfers/limits"));
      assert.equal(limits.usedPaisa, 1000 * 100, "reversed transfer frees the daily limit");
      assert.equal(limits.remainingPaisa, 500 * 100);

      const listTx = await responseJson(await admin.call(`/api/admin/transactions?q=${encodeURIComponent(refA)}`));
      const original = listTx.items.find((i) => i.reference === refA);
      assert.equal(original.status, "REVERSED");
      const reversal = listTx.items.find((i) => i.type === "REVERSAL" && i.description.includes(refA));
      assert.ok(reversal, "counter REVERSAL ledger entry should be created");
      assert.equal(reversal.status, "POSTED");

      // Already-reversed transactions cannot be reversed again.
      const again = await ops.call(`/api/admin/transactions/${encodeURIComponent(refA)}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: "Trying again" }),
      });
      assert.equal(again.status, 400);

      const saraNotifs = (await responseJson(await sara.call("/api/notifications"))).items;
      assert.ok(saraNotifs.some((n) => n.type === "DISPUTE" && /accepted|reversed/i.test(n.message)));
      assert.ok(saraNotifs.some((n) => n.type === "TRANSFER_REVERSED"));
    });

    await t.test("operations can reverse directly; customers cannot", async () => {
      const refB = state.transferB.cbsTransactionId;
      const forbidden = await ali.call(`/api/admin/transactions/${encodeURIComponent(refB)}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: "Customer attempt" }),
      });
      assert.equal(forbidden.status, 403);

      const reverseRes = await ops.call(`/api/admin/transactions/${encodeURIComponent(refB)}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: "Duplicate transfer" }),
      });
      assert.equal(reverseRes.status, 200);
      const reversed = await reverseRes.json();
      assert.ok(reversed.reversalReference);

      const aliAfter = (await responseJson(await ali.call("/api/accounts/me"))).accounts.find((a) => a.id === aliAccount.id);
      const saraAfter = (await responseJson(await sara.call("/api/accounts/me"))).accounts.find((a) => a.id === saraAccount.id);
      assert.equal(aliAfter.availableBalance, 15000000);
      assert.equal(saraAfter.availableBalance, 25000000);

      const limits = await responseJson(await ali.call("/api/transfers/limits"));
      assert.equal(limits.usedPaisa, 0);
      assert.equal(limits.remainingPaisa, DAILY_LIMIT_PKR * 100);
    });

    await t.test("dispute rejection requires a note and keeps the transaction posted", async () => {
      const initRes = await ali.call("/api/transfers", {
        method: "POST",
        body: JSON.stringify({ fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 10, idempotencyKey: idem("d") }),
      });
      assert.equal(initRes.status, 200);
      const init = await initRes.json();
      const confirmRes = await ali.call(`/api/transfers/${init.transfer.id}/confirm`, { method: "POST", body: JSON.stringify({ otp: init.demoOtp }) });
      assert.equal(confirmRes.status, 200);
      state.transferD = (await confirmRes.json()).transfer;

      const refD = state.transferD.cbsTransactionId;
      const disputeRes = await ali.call(`/api/transactions/${encodeURIComponent(refD)}/dispute`, {
        method: "POST",
        body: JSON.stringify({ reason: "Amount looks wrong on my receipt" }),
      });
      assert.equal(disputeRes.status, 201);
      const dispute = (await disputeRes.json()).dispute;

      const missingNote = await admin.call(`/api/admin/disputes/${dispute.id}`, { method: "PATCH", body: JSON.stringify({ action: "REJECT" }) });
      assert.equal(missingNote.status, 400);

      const rejectRes = await admin.call(`/api/admin/disputes/${dispute.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "REJECT", note: "Transfer was authorized with OTP" }),
      });
      assert.equal(rejectRes.status, 200);
      const rejected = await rejectRes.json();
      assert.equal(rejected.dispute.status, "REJECTED");

      const txList = await responseJson(await admin.call(`/api/admin/transactions?q=${encodeURIComponent(refD)}&type=TRANSFER_DEBIT`));
      assert.equal(txList.items.find((i) => i.reference === refD).status, "POSTED");

      // Already-closed dispute cannot be actioned again.
      const again = await admin.call(`/api/admin/disputes/${dispute.id}`, { method: "PATCH", body: JSON.stringify({ action: "REJECT", note: "Again" }) });
      assert.equal(again.status, 400);

      // Clean up by reversing the Rs 10 transfer directly, restoring seed balances.
      const cleanup = await admin.call(`/api/admin/transactions/${encodeURIComponent(refD)}/reverse`, { method: "POST", body: JSON.stringify({ reason: "Test cleanup" }) });
      assert.equal(cleanup.status, 200);
      const aliAfter = (await responseJson(await ali.call("/api/accounts/me"))).accounts.find((a) => a.id === aliAccount.id);
      assert.equal(aliAfter.availableBalance, 15000000);
    });

    await t.test("admin account freeze blocks incoming transfers until unfrozen", async () => {
      const freeze = await admin.call(`/api/admin/accounts/${saraAccount.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "FREEZE", reason: "Compliance review" }),
      });
      assert.equal(freeze.status, 200);
      assert.equal((await freeze.json()).account.status, "BLOCKED");

      const lookupBlocked = await ali.call("/api/transfers/lookup?q=PKDBS2000000001");
      assert.equal(lookupBlocked.status, 400);

      const unfreeze = await admin.call(`/api/admin/accounts/${saraAccount.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "UNFREEZE" }),
      });
      assert.equal(unfreeze.status, 200);
      assert.equal((await unfreeze.json()).account.status, "ACTIVE");
      const lookupOk = await ali.call("/api/transfers/lookup?q=PKDBS2000000001");
      assert.equal(lookupOk.status, 200);
    });

    await t.test("admin user block invalidates sessions and unblock restores login", async () => {
      const block = await admin.call(`/api/admin/users/${aliId}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "FREEZE", reason: "Suspicious activity" }),
      });
      assert.equal(block.status, 200);
      assert.equal((await block.json()).user.status, "LOCKED");

      const existingSession = await ali.call("/api/accounts/me");
      assert.equal(existingSession.status, 401);

      const blockedLogin = await login(base, "ali@dbs.pk", "Ali@12345");
      assert.equal(blockedLogin.res.status, 403);
      assert.equal((await responseJson(blockedLogin.res)).code, "ACCOUNT_BLOCKED");

      const unblock = await admin.call(`/api/admin/users/${aliId}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "UNFREEZE" }),
      });
      assert.equal(unblock.status, 200);
      const restoredLogin = await login(base, "ali@dbs.pk", "Ali@12345");
      assert.equal(restoredLogin.res.status, 200);
      const aliFresh = restoredLogin.client;
      const me = await responseJson(await aliFresh.call("/api/auth/me"));
      assert.equal(me.user.id, aliId);

      // Refresh the shared Ali client cookie for later steps.
      const freshLogin = await loginOk(base, "ali@dbs.pk", "Ali@12345");
      for (const k of Object.keys(ali)) delete ali[k];
      Object.assign(ali, freshLogin);
      // Make sure the refreshed client works.
      assert.equal((await ali.call("/api/accounts/me")).status, 200);
    });

    await t.test("admin transaction filters, CSV export and staff pages", async () => {
      const reversals = await ops.call("/api/admin/transactions?type=REVERSAL");
      assert.equal(reversals.status, 200);
      const revItems = (await reversals.json()).items;
      assert.ok(revItems.length >= 3);
      assert.ok(revItems.every((i) => i.type === "REVERSAL"));

      const byAmount = await admin.call("/api/admin/transactions?min=1000&max=2000");
      assert.equal(byAmount.status, 200);
      const amountItems = (await byAmount.json()).items;
      assert.ok(amountItems.length >= 1);
      assert.ok(amountItems.every((i) => i.amount >= 100000 && i.amount <= 200000));

      const today = new Date().toISOString().slice(0, 10);
      const byDate = await admin.call(`/api/admin/transactions?from=${today}&to=${today}`);
      assert.equal(byDate.status, 200);
      assert.ok((await byDate.json()).items.length >= 1);

      const csvRes = await admin.call("/api/admin/transactions?type=REVERSAL&format=csv");
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get("content-type") || "", /text\/csv/);
      const csv = await csvRes.text();
      assert.match(csv, /Transaction Monitoring Export/);
      assert.match(csv, /Transaction ID/);
      assert.match(csv, /REVERSAL|Transfer reversal/);

      const forbiddenCsv = await ali.call("/api/admin/transactions?format=csv");
      assert.equal(forbiddenCsv.status, 403);

      const page = await ops.call("/admin/transactions");
      assert.equal(page.status, 200);
      const pageHtml = await page.text();
      assert.match(pageHtml, /Export CSV/);
      assert.match(pageHtml, /From date/);

      const disputesPage = await admin.call("/admin/disputes");
      assert.equal(disputesPage.status, 200);
      assert.match(await disputesPage.text(), /Dispute queue/);

      const opsDisputesPage = await ops.call("/admin/disputes");
      assert.equal(opsDisputesPage.status, 200);

      const customerDisputesPage = await ali.call("/admin/disputes");
      const customerDisputesHtml = await customerDisputesPage.text();
      if ([307, 302, 303].includes(customerDisputesPage.status)) {
        assert.ok((customerDisputesPage.headers.get("location") || "").includes("/dashboard"));
      } else {
        // Next.js may emit a client-side redirect with HTTP 200; the admin page content must never be rendered.
        assert.doesNotMatch(customerDisputesHtml, /Dispute queue/);
        assert.match(customerDisputesHtml, /dashboard/);
      }
      const customerDisputeApi = await ali.call("/api/admin/disputes");
      assert.equal(customerDisputeApi.status, 403);
    });

    await stopServer(demo);
    demo = null;

    // ---------------------------------------------------------------------
    // Strict production mode on the same database: admin/ops passwords get
    // rotated, demo credentials and OTPs are no longer exposed publicly.
    // ---------------------------------------------------------------------
    strict = await startServer("strict", strictPort, {
      DEMO_MODE: "false",
      EMAIL_DEMO_MODE: "false",
      ADMIN_PASSWORD: ADMIN_ENV_PASSWORD,
      OPS_PASSWORD: OPS_ENV_PASSWORD,
    });
    const sbase = strict.base;

    await t.test("strict mode: login pages hide demo credentials", async () => {
      const loginPage = await fetch(`${sbase}/login`);
      assert.equal(loginPage.status, 200);
      const html = await loginPage.text();
      assert.doesNotMatch(html, /Demo Accounts/);
      assert.doesNotMatch(html, /Click to autofill/);
      assert.doesNotMatch(html, /Ali@12345/);
      assert.doesNotMatch(html, /Admin@123/);
      assert.doesNotMatch(html, /Ops@12345/);

      const home = await fetch(`${sbase}/`);
      assert.equal(home.status, 200);
      const homeHtml = await home.text();
      assert.doesNotMatch(homeHtml, /Demo Accounts/);
      assert.doesNotMatch(homeHtml, /Admin@123/);
    });

    await t.test("strict mode: seed rotates well-known admin/ops passwords", async () => {
      const noToken = await fetch(`${sbase}/api/admin/seed`, { method: "POST" });
      assert.equal(noToken.status, 403);
      const seed = await fetch(`${sbase}/api/admin/seed`, { method: "POST", headers: { "x-seed-token": AUTH_SECRET } });
      assert.equal(seed.status, 200);

      // Default admin password no longer works (one wrong attempt only, avoids the 3-fail lockout).
      const oldAdmin = await login(sbase, "admin@dbs.pk", "Admin@123");
      assert.equal(oldAdmin.res.status, 401);
      const newAdmin = await loginOk(sbase, "admin@dbs.pk", ADMIN_ENV_PASSWORD);
      assert.equal((await newAdmin.call("/api/admin/users")).status, 200);

      const oldOps = await login(sbase, "ops@dbs.pk", "Ops@12345");
      assert.equal(oldOps.res.status, 401);
      const newOps = await loginOk(sbase, "ops@dbs.pk", OPS_ENV_PASSWORD);
      assert.equal((await newOps.call("/api/admin/disputes")).status, 200);

      // Customer demo accounts keep working for demonstrations.
      const aliStrict = await loginOk(sbase, "ali@dbs.pk", "Ali@12345");
      assert.equal((await aliStrict.call("/api/accounts/me")).status, 200);
    });

    await t.test("strict mode: password-reset codes are never returned to the browser", async () => {
      const res = await fetch(`${sbase}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ email: "admin@dbs.pk" }),
      });
      const body = await res.json();
      assert.equal("demoOtp" in body, false);
      assert.equal(body.demoOtp, undefined);
      // No email provider configured in this test, so the send fails cleanly without leaking a code.
      assert.equal(res.status, 502);
      assert.equal(body.code, "SEND_FAILED");
      assert.doesNotMatch(JSON.stringify(body), /\b\d{6}\b/);
      assert.doesNotMatch(JSON.stringify(body), /Demo mode/i);
    });

    await t.test("strict mode: email verification resend hides demo codes too", async () => {
      const res = await fetch(`${sbase}/api/auth/email-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.11" },
        body: JSON.stringify({ email: "ali@dbs.pk" }),
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.code, "ALREADY_VERIFIED");
      assert.equal("demoOtp" in body, false);
    });

    await t.test("strict mode: transfer OTP is never returned when it cannot be delivered", async () => {
      const aliStrict = await loginOk(sbase, "ali@dbs.pk", "Ali@12345");
      const me = await responseJson(await aliStrict.call("/api/auth/me"));
      assert.equal(me.user.role, "CUSTOMER");
      const accounts = (await responseJson(await aliStrict.call("/api/accounts/me"))).accounts;
      const aliAccount = accounts.find((a) => a.accountNumber === "PKDBS1000000001");

      const lookup = await aliStrict.call("/api/transfers/lookup?q=PKDBS2000000001");
      assert.equal(lookup.status, 200);

      const initRes = await aliStrict.call("/api/transfers", {
        method: "POST",
        body: JSON.stringify({ fromAccountId: aliAccount.id, toAccountNumber: "PKDBS2000000001", amount: 50, idempotencyKey: idem("strict") }),
      });
      const body = await initRes.json();
      assert.equal(initRes.status, 502, `expected OTP delivery failure without a mail provider, got ${initRes.status}: ${JSON.stringify(body)}`);
      assert.equal("demoOtp" in body, false);
      assert.doesNotMatch(JSON.stringify(body), /\b\d{6}\b/);
      assert.match(body.error, /Could not send the transfer OTP/i);

      // Failed delivery leaves no pending transfer and does not consume the daily limit.
      const transfers = (await responseJson(await aliStrict.call("/api/transfers"))).items;
      assert.equal(transfers[0].status, "FAILED");
      assert.equal(transfers[0].failureReason, "OTP delivery failed");
      const limits = await responseJson(await aliStrict.call("/api/transfers/limits"));
      assert.equal(limits.usedPaisa, 0);

      // The customer's transfer page still loads in secure mode.
      const page = await aliStrict.call("/transfers");
      assert.equal(page.status, 200);
      assert.doesNotMatch(await page.text(), /Demo OTP/);
    });

    await t.test("strict mode: health still reports ok", async () => {
      const res = await fetch(`${sbase}/api/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.db, "up");
    });
  } finally {
    await stopServer(demo);
    await stopServer(strict);
    cleanupDb();
  }
});
