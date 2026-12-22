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

| Role | Email | Password |
| --- | --- | --- |
| Customer (Ali Khan) | `ali@dbs.pk` | `Ali@12345` |
| Customer (Sara Ahmed) | `sara@dbs.pk` | `Sara@12345` |
| Operations | `ops@dbs.pk` | `Ops@12345` |
| Admin | `admin@dbs.pk` | `Admin@123` |

Ali's bank account ID: `PKDBS1000000001` (Savings, PKR 150,000)  
Sara's bank account ID: `PKDBS2000000001` (Current, PKR 250,000)

Use Ali and Sara in two browser sessions/tabs to try same-bank transfers end-to-end (including OTP confirmation, debit/credit in the mock CBS, notifications, and audit logs).

## Features

- Registration with profile photo, login with show/hide password eye, role-based access (Customer / Operations / Admin)
- Brute-force protection: 3 wrong passwords temporarily lock sign-in for 3 minutes with a live countdown (admin block is separate and does not expire)
- Admin user block: blocking a user (with an optional reason) signs them out immediately, disables login and all banking APIs for their existing session, shows a clear "Account blocked" notice with the reason on the login screen, and sends an in-app notification. A password reset or email verification does not lift an admin block — only an admin "Unblock" restores access (which also records an "Account restored" notification).
- Admin account freeze/close: frozen or closed accounts immediately reject transfers and bill payments, and the customer receives an in-app notification with the reason.
- Account opening application, document upload (CNIC front/back), mock KYC verification, operations review and approval
- Mock CBS account creation and activation on approval
- Beneficiaries (add, edit, delete), transfers to own accounts or saved beneficiaries with idempotency and OTP confirmation
- Bill payments and mobile top-ups (demo billers)
- Transaction history with search and date/amount/type filters, printable/PDF receipts, account details and PDF/CSV statements
- Transfer history, in-app notifications, audit logs
- Admin account management (add balance, freeze/unfreeze with reason, close, delete), user management (block/unblock users with reason) and transaction monitoring
- Mobile-optimized UI

## Run locally

```bash
npm install
npx prisma db push
npm run dev
```

Open <http://localhost:3001>. Demo data is seeded automatically on first dashboard load (or via `GET /api/admin/seed`).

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
| `AUTH_SECRET` | random per container | Fixed session/encryption secret; also encrypts the remote data snapshot |
| `HF_TOKEN` | unset | Optional: Hugging Face token with write access to the private snapshot dataset (Railway/HF persistence) |
| `HF_DATA_REPO` | `Hariscool/bank-of-america-dbs-demo-data` | Private dataset used for encrypted SQLite + uploads snapshots |
| `PORT` | `7860` | Application port |

The container applies the Prisma schema, seeds the demo data, and starts Next.js on port `7860`.

## Live deployment (Railway — free Docker host)

Live demo: <https://bank-of-america-dbs-demo-production.up.railway.app>

The public repository `https://github.com/harisbz987-wq/bank-of-america-dbs-demo` is connected to **Railway** and deployed from `Dockerfile` on the Free plan. Pushes to `main` redeploy automatically once the Railway GitHub App has access to the repository.

- Free plan: $5/month usage credit, no credit card, 1 project with up to 3 services, up to 1 vCPU / 0.5 GB RAM per service, `*.up.railway.app` domain. Services sleep after 5–10 minutes without outbound traffic and wake on the next request.
- Build/run settings: Dockerfile builder, health check `/login`, `PORT=3000` (Railway's proxy routes to the container port).
- Runtime env: `AUTH_SECRET` (fixed secret — must match the snapshot encryption key), `NODE_ENV=production`, `PORT=3000`, `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_DEMO_MODE`, `EMAIL_PROVIDER`, `HF_TOKEN`.
- On boot the entrypoint restores the latest encrypted snapshot (when `HF_TOKEN` is set), runs `prisma db push --skip-generate`, starts Next.js on `$PORT`, seeds the demo data through `/api/admin/seed`, then watches for local DB/upload changes and syncs snapshots.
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

Note: the seeded demo accounts use `@dbs.pk` addresses that cannot receive real mail, so on the live site (real email mode) password reset works for accounts registered with real email addresses. With `EMAIL_DEMO_MODE=true` the code is shown on screen and works for any account.

Provider: **Brevo transactional email API** (free plan: 300 emails/day, no card).

| Variable | Example | Notes |
| --- | --- | --- |
| `BREVO_API_KEY` | `xkeysib-...` | Brevo API key; never commit it |
| `EMAIL_FROM` | `you@example.com` | Must be a verified sender in Brevo |
| `EMAIL_FROM_NAME` | `Bank of America` | Display name on the email |
| `EMAIL_DEMO_MODE` | `true` / `false` | `true` skips Brevo and shows the code on screen/console (useful locally); `false` sends real email |

Brevo setup notes:

- Add the sender under **Senders & Domains** and click the verification link.
- If **Security → Authorised IPs** is enabled, requests from other IPs (including this computer and the SnapDeploy container) get `401 unrecognised IP address`. Disable the IP restriction or allow the server IPs before switching `EMAIL_DEMO_MODE` to `false`.
- Without a custom domain, mail is sent from the verified sender address and may land in spam. For better deliverability, verify a domain in Brevo and use it in `EMAIL_FROM`.

## Deploy on Hugging Face Spaces

1. Create a new **Docker** Space (blank template) under your account.
2. Push this repository to the Space remote (`main` branch).
3. The Space builds from `Dockerfile`, exposes port `7860`, and runs the app.
4. Optional: add `AUTH_SECRET` as a Space secret and enable persistent storage so the SQLite database and uploaded files survive restarts.

Note: without persistent storage, the demo database resets to the seeded demo state whenever the Space restarts or rebuilds. Profile photos and uploaded documents are stored on local disk (`.data/uploads`) and are also reset on restart.
