---
title: Bank of America Digital Banking Demo
emoji: 🏦
colorFrom: blue
colorTo: red
sdk: docker
app_port: 7860
pinned: false
short_description: Next.js + Prisma mock digital banking demo
---

# Bank of America — Digital Banking (Demo)

A responsive, full-stack digital banking demo built with **Next.js (App Router) + TypeScript + Prisma + SQLite + Tailwind CSS**, with mocked core-banking, identity/KYC, OTP and notification services.

> This is a demonstration app with mock banking services. It is not a real bank and must not be used with real financial data.

## Demo accounts

| Role | Email | Demo-mode password |
| --- | --- | --- |
| Customer (Ali Khan) | `ali@dbs.pk` | `Ali@12345` |
| Customer (Sara Ahmed) | `sara@dbs.pk` | `Sara@12345` |
| Operations | `ops@dbs.pk` | `Ops@12345` |
| Admin | `admin@dbs.pk` | `Admin@123` |

Ali's bank account ID: `PKDBS1000000001` (Savings, PKR 150,000)  
Sara's bank account ID: `PKDBS2000000001` (Current, PKR 250,000)

Use Ali and Sara in two browser sessions/tabs to try same-bank transfers end-to-end (including OTP confirmation, debit/credit in the mock CBS, notifications, and audit logs).

### Demo mode vs. public deployment (security)

Demo-only shortcuts are controlled by the server-side `DEMO_MODE` flag (`src/lib/demo-mode.ts`). There are two modes:

- **Demo mode** (`DEMO_MODE=true`, or any `next dev` session where `DEMO_MODE` is unset): the login page lists the demo accounts with click-to-autofill, demo OTPs are returned in API responses and shown on screen, and transfers/verifications work without an email provider. The Admin/Operations demo passwords above are active. Use this only locally or for a controlled presentation.
- **Secure mode** (`DEMO_MODE=false`, the default when `NODE_ENV=production` and the variable is unset): 
  - The login page and home page contain **no demo accounts or passwords** (the list is not even part of the page bundle).
  - On first seed, the seeded `admin@dbs.pk` and `ops@dbs.pk` accounts have their well-known demo passwords **rotated** to `ADMIN_PASSWORD` / `OPS_PASSWORD` when set, otherwise to a random unguessable password. An audit entry `SEED_PRIVILEGED_PASSWORD_ROTATED` is recorded.
  - Demo OTP codes (`demoOtp`) are never returned to the browser and demo messages are hidden. Email verification and password-reset codes are only delivered by email.
  - Transfer OTPs are emailed to the customer's registered address. For seeded `@dbs.pk` demo customers (whose addresses cannot receive real mail) the OTP can be routed to a monitored inbox with `DEMO_OTP_INBOX`; if no deliverable address exists the transfer fails safely with HTTP 502 and no OTP is leaked. Real customers always receive the OTP at their own email.
  - Ali and Sara (`ali@dbs.pk` / `sara@dbs.pk`) keep their demo customer passwords so the banking flow remains demonstrable without exposing staff access.
  - Completed/reversed transfer notification emails are only sent in secure mode when Brevo is configured; `@dbs.pk` addresses are skipped.
  - `EMAIL_DEMO_MODE` defaults to the `DEMO_MODE` value only when no email provider is configured; setting it to `false` always forces real email delivery.

`POST /api/admin/seed` (and the legacy `GET`) now requires an `x-seed-token` header equal to `AUTH_SECRET` (timing-safe comparison), so the public URL cannot be used to trigger seeding or password rotation. The Docker entrypoint sends this header automatically.

## Features

- Registration with profile photo, login with show/hide password eye, role-based access (Customer / Operations / Admin)
- Brute-force protection: 3 wrong passwords temporarily lock sign-in for 3 minutes with a live countdown (admin block is separate and does not expire)
- Admin user block: blocking a user (with an optional reason) signs them out immediately, disables login and all banking APIs for their existing session, shows a clear "Account blocked" notice with the reason on the login screen, and sends an in-app notification. A password reset or email verification does not lift an admin block — only an admin "Unblock" restores access (which also records an "Account restored" notification).
- Admin account freeze/close: frozen or closed accounts immediately reject transfers and bill payments, and the customer receives an in-app notification with the reason.
- Account opening application, document upload (CNIC front/back), mock KYC verification, operations review and approval
- Mock CBS account creation and activation on approval
- Beneficiaries (add, edit, delete), transfers to own accounts or saved beneficiaries with idempotency and OTP confirmation
- Transfer limits: PKR 200,000 per transfer and a daily limit of PKR 500,000 per customer (`DAILY_TRANSFER_LIMIT_PKR`), enforced both at initiation and at OTP confirmation. Usage counts `AUTHORIZED`, `SUBMITTED_TO_CBS`, `COMPLETED` and `REVERSED` history correctly (reversals restore the limit), resets at midnight Pakistan time, is exposed at `GET /api/transfers/limits`, and is shown on the transfer page.
- Bill payments and mobile top-ups (demo billers)
- Transaction history with search and date/amount/type filters, printable/PDF receipts, account details and PDF/CSV statements
- Transfer history, in-app notifications (transfer completed, funds received, transfer reversed), audit logs, optional Brevo emails for transfer completion/reversal
- Customer dispute reporting: from a transfer receipt a customer can open a dispute (`POST /api/transactions/[reference]/dispute`). One open dispute per customer per transaction.
- Operations/Admin **Disputes & reversals** queue (`/admin/disputes`): accept a dispute to reverse the transfer, or reject it with a required note. Every decision notifies the customer and is audited.
- Direct transfer reversal from the receipt page or `POST /api/admin/transactions/[reference]/reverse` (ADMIN/OPERATIONS only). Reversal is atomic and balance-checked: the recipient must have enough available balance, the funds are moved back in the mock CBS, a counter `REVERSAL` ledger entry is posted, the original transaction becomes `REVERSED`, the transfer request becomes `REVERSED`, both parties are notified, and audit + optional email notifications are written.
- Admin/Operations transaction monitoring with filters (search, type including `REVERSAL`, status, **date from/to**, **min/max amount**) and **CSV export** (`GET /api/admin/transactions?...&format=csv`, up to 5,000 rows) plus a Dispute column
- Admin account management (add balance, freeze/unfreeze with reason, close, delete), user management (block/unblock users with reason) and transaction monitoring
- Operational polish: `GET /api/health` liveness + database readiness probe (returns 503 when SQLite is unavailable), security headers in `next.config.ts` (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS, `X-Powered-By` removed), custom 404/error pages, and CI with automated API tests
- Mobile-optimized UI

## Run locally

```bash
npm install
npx prisma db push
npm run dev
```

Open <http://localhost:3001>. Demo data is seeded automatically on first dashboard load (or via `POST /api/admin/seed` with an `x-seed-token` header equal to `AUTH_SECRET`; `.env` has a dev secret). Local development runs in demo mode unless you set `DEMO_MODE=false`.

## Automated tests and CI

- `npm run typecheck` — TypeScript (`tsc --noEmit`)
- `npm run test:api` — end-to-end API integration tests (`tests/api.test.mjs`, Node's built-in test runner). Requires a production build (`npm run build`) first. The suite boots the built app twice against an isolated SQLite file (`prisma/e2e-test.db`, deleted afterwards, never your dev database):
  1. **Demo mode** (`DEMO_MODE=true`): health + security headers, token-protected seed, demo accounts on the login page, customer/ops/admin logins, recipient lookup by account and phone, transfer initiation + idempotency + wrong/correct OTP + balances + notifications + receipt/statement PDF & CSV, daily/per-transfer limits, dispute open/reverse/reject, direct reversal, admin account freeze/unfreeze, user block/unblock, transaction filters + CSV export + staff pages.
  2. **Strict production mode** (`DEMO_MODE=false`): login pages hide all demo credentials, seed rotates the default Admin/Ops passwords to `ADMIN_PASSWORD`/`OPS_PASSWORD`, Ali/Sara logins still work, password-reset/verification codes are never returned to the browser, and transfer OTPs are never returned when email delivery is unavailable (502).
- GitHub Actions workflow `.github/workflows/ci.yml` runs `npm ci`, `prisma generate`, `npm run typecheck`, `npm run build` and `npm run test:api` on Node 22 for every push/PR to `main` (or `master`).

## Run with Docker

```bash
docker build -t dbs-demo .
docker run -p 7860:7860 -v dbs_data:/data dbs-demo
```

Open <http://localhost:7860>.

Environment variables:

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `file:/data/demo.db` | SQLite database location (mount a persistent volume at `/data` in Docker) |
| `AUTH_SECRET` | random per container | Fixed session/encryption secret; also encrypts the remote data snapshot and authenticates `/api/admin/seed` via `x-seed-token` |
| `DEMO_MODE` | `true` in local dev, `false` in production | Enables demo accounts on the login page and on-screen demo OTPs. Leave `false` on any public URL |
| `ADMIN_PASSWORD` | random when unset | Secure-mode password set for `admin@dbs.pk` on first seed (only used when `DEMO_MODE=false`) |
| `OPS_PASSWORD` | random when unset | Secure-mode password set for `ops@dbs.pk` on first seed (only used when `DEMO_MODE=false`) |
| `DEMO_OTP_INBOX` | unset | Optional monitored inbox for transfer OTPs of seeded `@dbs.pk` customers in secure mode |
| `DAILY_TRANSFER_LIMIT_PKR` | `500000` | Per-customer daily same-bank transfer limit in PKR (resets at midnight PKT). Per-transfer limit is fixed at PKR 200,000 |
| `HF_TOKEN` | unset | Optional: Hugging Face token with write access to the private snapshot dataset (Railway/HF persistence) |
| `HF_DATA_REPO` | `Hariscool/bank-of-america-dbs-demo-data` | Private dataset used for encrypted SQLite + uploads snapshots |
| `PORT` | `7860` | Application port |

The container applies the Prisma schema, seeds the demo data, and starts Next.js on port `7860`.

## Live deployment (Railway — free Docker host)

Live demo: <https://bank-of-america-dbs-demo-production.up.railway.app>

The public repository `https://github.com/harisbz987-wq/bank-of-america-dbs-demo` is connected to **Railway** and deployed from `Dockerfile` on the Free plan. Pushes to `main` redeploy automatically (GitHub auto-deploy verified with a successful deployment).

**Clarification:** Railway is the live host that runs the Next.js app. Hugging Face is **only encrypted snapshot storage** (a private dataset holding the DB + uploads backup) — it does not serve or host the website. SnapDeploy/Render are no longer used for hosting.

- Free plan: $5/month usage credit, no credit card, 1 project with up to 3 services, up to 1 vCPU / 0.5 GB RAM per service, `*.up.railway.app` domain. Services sleep after 5–10 minutes without outbound traffic and wake on the next request.
- Build/run settings: Dockerfile builder, health check `/login`, `PORT=3000` (Railway's proxy routes to the container port). Optional uptime monitor probe: `/api/health`.
- Runtime env (secure public deployment): `AUTH_SECRET` (fixed secret — must match the snapshot encryption key, also used as the seed token), `NODE_ENV=production`, `PORT=3000`, `DEMO_MODE=false`, `EMAIL_DEMO_MODE=false`, `ADMIN_PASSWORD` and `OPS_PASSWORD` (strong values, stored only as Railway variables), `DEMO_OTP_INBOX` (optional, for seeded `@dbs.pk` demo OTPs), `DAILY_TRANSFER_LIMIT_PKR` (optional), `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_PROVIDER`, `HF_TOKEN`.
- With `DEMO_MODE=false` the public login page shows no demo credentials and the default `Admin@123` / `Ops@12345` passwords stop working after the first boot seed. Change `ADMIN_PASSWORD` / `OPS_PASSWORD` only if you also intend to re-rotate (the seed records `SEED_PRIVILEGED_PASSWORD_ROTATED` and does not overwrite a changed password again); staff can always reset via Forgot password once email is configured.
- On boot the entrypoint restores the latest encrypted snapshot (when `HF_TOKEN` is set), runs `prisma db push --skip-generate`, starts Next.js on `$PORT`, seeds the demo data through `POST /api/admin/seed` (with `x-seed-token: $AUTH_SECRET`), then watches for local DB/upload changes and syncs snapshots. Only the Railway service should write to the snapshot dataset at a time.
- Containers have an ephemeral filesystem, so the SQLite database (`/data/demo.db`) and uploaded files would reset on sleep/restart/redeploy. To survive that, `scripts/data-sync.mjs` keeps an AES-256-GCM encrypted copy (key derived from `AUTH_SECRET`) of the DB and `.data/uploads` in the private Hugging Face dataset `Hariscool/bank-of-america-dbs-demo-data` and restores it before boot. The watcher only computes local fingerprints while idle, so an unused service can sleep and save Railway usage credit; every change is uploaded within a couple of seconds.
- The previous SnapDeploy container was stopped after the Railway migration to avoid two hosts writing to the same snapshot dataset.

## Email verification (OTP via Brevo)

New customers must verify their email address with a 6-digit code before they can sign in. Seeded demo accounts (`ali@dbs.pk`, `sara@dbs.pk`, `ops@dbs.pk`, `admin@dbs.pk`) are pre-verified so the demo logins keep working.

Flow:

1. `POST /api/auth/register` creates the account (unverified) and sends a code; it no longer starts a session.
2. `POST /api/auth/email-otp` sends/resends a code (60 second cooldown, max 5 per hour per account, max 12 per hour per IP).
3. `POST /api/auth/verify-email` checks the code (5 minute expiry, 5 attempts, single use), marks the email verified and starts the session.
4. Unverified customers trying to sign in get `EMAIL_NOT_VERIFIED` and are redirected to `/verify-email`.
5. `/profile` shows the email verification badge.

### Forgot / reset password (email OTP)

Every account role (customer, operations, admin) can reset its password with an email OTP:

1. The **Forgot password?** link on the login card opens `/forgot-password` (the typed email is carried over).
2. `POST /api/auth/forgot-password` sends a branded 6-digit code (60 second cooldown, max 5 per hour per account, max 12 per hour per IP). Unknown emails get the same generic response so accounts cannot be enumerated.
3. `POST /api/auth/reset-password` verifies the code (5 minute expiry, 5 attempts, single use), hashes the new password, unlocks a locked account, marks the email verified if it was not already and sends an in-app security notification. It does not start a session; the customer signs in with the new password.
4. Password rule for reset: at least 8 characters, including a letter and a number.

Note: the seeded demo accounts use `@dbs.pk` addresses that cannot receive real mail, so on the live site (real email mode) password reset works for accounts registered with real email addresses. With `EMAIL_DEMO_MODE=true` **and** `DEMO_MODE=true` the code is shown on screen and works for any account. On a public deployment (`DEMO_MODE=false`, `EMAIL_DEMO_MODE=false`) codes are never returned in API responses; reset/verification codes are only emailed, and transfer OTPs for `@dbs.pk` demo customers go to `DEMO_OTP_INBOX` if set (otherwise the transfer fails with 502 without leaking an OTP).

Provider: **Brevo transactional email API** (free plan: 300 emails/day, no card).

| Variable | Example | Notes |
| --- | --- | --- |
| `BREVO_API_KEY` | `xkeysib-...` | Brevo API key; never commit it |
| `EMAIL_FROM` | `you@example.com` | Must be a verified sender in Brevo |
| `EMAIL_FROM_NAME` | `Bank of America` | Display name on the email |
| `EMAIL_DEMO_MODE` | `true` / `false` | `true` skips Brevo and shows the code on screen/console in demo mode (useful locally); `false` forces real email delivery. Unset = demo mode only when no provider is configured |

Brevo setup notes:

- Add the sender under **Senders & Domains** and click the verification link.
- If **Security → Authorised IPs** is enabled, requests from other IPs (including this computer and the SnapDeploy container) get `401 unrecognised IP address`. Disable the IP restriction or allow the server IPs before switching `EMAIL_DEMO_MODE` to `false`.
- Without a custom domain, mail is sent from the verified sender address and may land in spam. For better deliverability, verify a domain in Brevo and use it in `EMAIL_FROM`.

## Deploy on Hugging Face Spaces

1. Create a new **Docker** Space (blank template) under your account.
2. Push this repository to the Space remote (`main` branch).
3. The Space builds from `Dockerfile`, exposes port `7860`, and runs the app.
4. Optional: add `AUTH_SECRET` as a Space secret and enable persistent storage so the SQLite database and uploaded files survive restarts.

Note: without persistent storage, the demo database resets to the seeded demo state whenever the Space restarts or rebuilds. Profile photos and uploaded documents are stored on local disk (`.data/uploads`) and are also reset on restart. On Hugging Face Space metadata above is kept for compatibility only; the live deployment runs on Railway with Hugging Face used solely as encrypted snapshot storage.
