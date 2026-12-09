# 記帳本 · Two-Person Ledger

A private bookkeeping app for two people, installed on iPhone as a full-screen PWA. My partner and I use it every day for our real income, spending and budgets.

兩個人共用的記帳 App，裝在 iPhone 主畫面上使用，我和另一半每天都在用。

> The live app is login-only, so there is no public demo. This repository is the full source.

---

## Why I built this

Off-the-shelf budgeting apps were either paid, full of ads, or didn't fit how we share money: each person records their own spending, both can see everything, and nothing is split. I wanted a free tool that fits exactly that, with login as easy as Face ID.

## Features

- **Face ID login (passkeys / WebAuthn)**, with sessions that renew for a year on each use and a "log out all devices" button
- **Google sign-in fallback** behind Cloudflare Access, for a phone whose company profile blocks saving passkeys
- **Records:** income and spending by category, a "shared" flag, and meal type for food
- **Four views:** mine / partner's / shared / both together, with month switching
- **Budgets:** monthly total and per-category budgets, plus a **daily budget** (monthly budget minus fixed bills, divided by days) with a calendar of on-budget days
- **Credit cards:** per-card budgets by billing cycle, last statement, and "mark as paid", kept apart from cash totals
- **Recurring bills:** in-app reminder on the due day, with a monthly claim so a bill is never recorded twice
- **Stats:** category donut and daily spending bars, drawn in plain SVG
- **Shopping list, to-dos and message board** with stickers; a bought item can turn into an expense in one tap
- **Push notifications** on the iPhone lock screen (new message, to-do assigned to you, new shopping item, overspending)
- **CSV export:** by month, year or all, opens cleanly in Excel (BOM, formula-injection safe)
- A capybara mascot whose mood follows how the budget is going

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vanilla JavaScript (ES modules), HTML, CSS, no framework; installable PWA with a service worker |
| Backend | Cloudflare Pages Functions (serverless) |
| Database | Cloudflare D1 (SQLite) |
| Auth | WebAuthn passkeys (`@simplewebauthn/server`), Cloudflare Access JWT check (`jose`) for setup pages |
| Push | Web Push written from scratch with WebCrypto (VAPID signing + `aes128gcm` payload encryption) |
| Hosting | Cloudflare free tier, running at zero cost |

## Engineering notes

- **Own Web Push implementation:** no push library; `lib/webpush.js` signs VAPID JWTs and encrypts payloads with the Web Crypto API so it runs on the Workers runtime.
- **Security:** strict Content-Security-Policy (no inline scripts or styles), HTTP-only session cookies, one-time WebAuthn challenges, and setup pages locked to two email addresses through Cloudflare Access.
- **Safe schema changes on live data:** the app holds real records, so every change is additive; changes to existing tables live in `migrations/` and run before `schema.sql`.
- **Auto-update on iPhone:** each deploy stamps a version file; the app checks it when reopened and reloads itself, so the home-screen app never gets stuck on an old version.

## Project structure

```
functions/   API routes (Pages Functions): transactions, budgets, cards, recurring, push, login…
lib/         shared server code: auth, sessions, budgets, daily budget, Web Push
public/      the PWA: index.html, js/, css/, icons, service worker
migrations/  SQL changes to existing tables
schema.sql   database schema
scripts/     local dev server, icon builder, version stamp
```

## Run locally

Needs Node.js and a Cloudflare account (free).

```bash
npm install
npm run db:local     # create the local D1 database
npm run dev          # http://localhost:8788
```

Secrets go in `.dev.vars` (not committed): `ALLOWED_EMAILS` and `VAPID_PRIVATE_JWK`.

Deploy with `npm run deploy`.
