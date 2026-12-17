# Caisse Claire: one app for iPhone and Android

Cash in and out for any business. It started as the petty-cash app for a Maison Relais (cash advances to educators, receipts, change returned, reimbursements, cash counts, a camera receipt scanner, and Clara, the AI assistant). Version 1.1 adds shops, supermarkets, logistics companies and offices. It works in French (default), Lëtzebuergesch, Deutsch and English.

## Business types (version 1.1)

Each structure picks a type when it is created (change it any time in ⚙︎ Réglages). The type turns on modules and sets the tabs:

| Type | Modules | Tabs |
|---|---|---|
| Maison Relais / crèche | advances | Aperçu, Reçus, Livre, Équipe, Clara (unchanged) |
| Commerce / magasin | tills, stock, supplier invoices, advances | Aperçu, Caisses, Stock, Livre, Plus |
| Supermarché | same, with higher limits | Aperçu, Caisses, Stock, Livre, Plus |
| Logistique / transport | cash on delivery, stock, supplier invoices, advances | Aperçu, Livraisons, Stock, Livre, Plus |
| Entreprise / bureau | supplier invoices, advances | Aperçu, Factures, Reçus, Livre, Plus |

What the modules do, and the problems they catch:

- **Tills and shifts**: open a till with a float, record refunds and paid-outs during the shift, close it with the register's Z totals (cash and card), safe drops and a drawer count. The server computes over/short; a shortage above the tolerance needs a note. Alerts: tills left open, shortages, the same cashier short again and again, refunds above the limit or a high share of one cashier's sales. Daily Z report.
- **Cash in and out**: cash sales, paid-outs, customer refunds (reason required), bank deposits (slip number required), owner withdrawals. Alerts: cash on site above the limit, no bank deposit for a week, paid-outs without receipts, many cancelled entries.
- **Stock**: products with barcode (camera scanner), cost, price and minimum stock. Goods received are checked against the supplier's invoice; goods out need a reason (sale, waste, damaged, expired, theft, internal use, transfer, return); shelf counts correct the stock. Alerts: below minimum, expired and expiring goods (first in, first out), goods invoiced but not delivered, shrinkage rate.
- **Supplier invoices**: due dates, paid in cash (moves the cash book) or by bank, duplicate check. Alerts: due soon and overdue.
- **Cash on delivery**: drivers collect cash at the door and hand it in at the depot. Alerts: cash held too long, hand-in shortages, per-driver table.

Existing Maison Relais data keeps working unchanged. Database update: run `supabase/migrations/0003_business.sql` once (see `supabase/SETUP.md`).

It is **one codebase** (Expo / React Native, TypeScript) that builds both the **iPhone app and the Android app**. It uses the Supabase backend in `supabase/`: database, permissions, receipt storage and two AI functions. That's the same backend as the native iOS project, so both can run side by side.

```
App.tsx              entry point
src/i18n.ts          FR / LB / DE / EN texts (src/strings.json), money and date formats
src/ledger.ts        the cash-book rules (same as the web app and the server)
src/business.ts      business types, modules, categories and tabs
src/stock.ts         stock on hand, expiry, shrinkage and stock alerts
src/demo.ts          offline sample data: Maison Relais, shop, supermarket, logistics
src/backend.ts       Supabase connection + an offline demo with the same rules
src/store.tsx        app state and actions
src/screens/         sign-in, structures, tabs (incl. tills, stock, deliveries, invoices), forms, scanners
supabase/            database (SQL), receipt storage, AI functions (read-receipt, ask-clara)
tests/               unit tests of the money logic
docs/screenshots/    screens from the test run
```

---

## 1. Try it on your phone in 5 minutes (no server needed)

1. Install **Node.js 20 or newer** on your Mac or PC: https://nodejs.org
2. In Terminal, in this folder:
   ```bash
   npm install
   npx expo start
   ```
3. On your iPhone or Android phone, install the free **Expo Go** app (App Store / Google Play).
4. Scan the QR code shown in Terminal: on iPhone with the Camera app, on Android from inside Expo Go.
5. Tap **Essayer la démo (sans compte)** and pick an example (Maison Relais, shop, supermarket or logistics). You get the whole app with sample data, kept only on that phone.

Your phone and computer must be on the same Wi-Fi. If they can't see each other, use `npx expo start --tunnel`.

## 2. Connect the real backend (shared by the whole team)

1. Set up Supabase once, following **Part A** of `supabase/SETUP.md`: create the project in Frankfurt, run the 3 SQL files, set up the e-mail code, deploy the 2 functions, add the Anthropic key.
2. Copy `.env.example` to `.env` and paste your **Project URL** and **anon key**.
3. Restart: `npx expo start`. The app now shows the e-mail sign-in.
4. Sign in, create your structure, then in **⚙︎ Réglages** set the budget and limit per advance and invite your team:
   - educators as **Éducateur (contributeur)**
   - your manager as **Lecteur**

## 3. Build the real apps (in the cloud, no Xcode or Android Studio)

Expo's build service (EAS) compiles and signs both apps for you.

```bash
npx eas-cli@latest login           # free Expo account
npx eas-cli@latest build:configure # once, links the project
```
Put your Supabase URL and anon key in `eas.json` (replace `YOUR-PROJECT` and `YOUR-ANON-KEY`).

### Android
- **Pilot, no store needed:**
  ```bash
  npx eas-cli@latest build -p android --profile preview
  ```
  You get a link to an **.apk** file. Open it on each Android phone to install (allow "install from this source").
- **Google Play:** create a Google Play Console account (one-time registration fee), then:
  ```bash
  npx eas-cli@latest build -p android --profile production
  npx eas-cli@latest submit -p android
  ```

### iPhone
This needs an **Apple Developer Program** membership (yearly fee).
- **Pilot on TestFlight:**
  ```bash
  npx eas-cli@latest build -p ios --profile production
  npx eas-cli@latest submit -p ios
  ```
  Then add colleagues as testers in App Store Connect → TestFlight.
- **App Store:** submit the same build for review from App Store Connect. The reviewer needs:
  - A demo account: they can use the built-in demo mode, which you should mention in the review notes.
  - A privacy policy URL.
  - The App Privacy answers: e-mail address, photos, other financial info; linked to the user; no tracking.

Later changes to texts or screens can go out without a new store review: `npx eas-cli@latest update`.

---

## What the app does

| Tab | |
| --- | --- |
| **Aperçu** | Cash-box balance, out with educators, spent vs budget, gaps, last count; Scan button; give an advance, pay back a receipt, top up, count; alerts; open advances |
| **Reçus** | Scan with the camera or choose photos; the server reads total, date, shop and receipt no. with Claude; receipts To link / Linked |
| **Livre** | Every movement with running balance; filters, search, all months; **Copy as CSV** opens the share sheet (mail, Drive, Files) |
| **Équipe** | Per educator code: advanced, spent, change, paid back, gap, open, missing receipts |
| **Clara** | Ask about the cash book in any of the 4 languages (or Portuguese) |

- **Scan:** after a scan, the app proposes the matching advance (★ when the amount matches), and one tap settles it.
- **GDPR:** educators are recorded by **code or initials only**, and full names are refused by the app and the database.
- **Audit:**
  - Nothing is ever deleted; entries are voided with a reason.
  - Amounts can't be changed after saving.
  - The server computes gaps and reimbursements.
  - A gap or a count difference needs a note.
- **Offline:** the last data loaded stays visible without a connection.

## What was tested

| Check | Result |
| --- | --- |
| TypeScript, strict mode, all 17 app files | 0 errors |
| Unit tests of the money logic (balance, settlement, gaps, team, alerts, receipt matching, FR/LB/DE/EN formats, codes not names) | 12/12 pass |
| **iOS bundle** and **Android bundle** compiled by Expo (Hermes) | Both build (iOS 659 modules, Android 694 modules) |
| Full run of the app on a phone-sized screen (390×844), demo mode: give advance (full name refused), settle with gap (note required), scan and AI read, ★ match and link, cash count, cash book, team, Clara, switch FR→LB→DE→EN | All steps pass, 0 errors; screenshots in `docs/screenshots/` |
| Database permissions (in `supabase/tests/`) | 35 checks pass |

**Not tested here:** running on a physical iPhone or Android phone, and the live Supabase server. Step 1 above takes 5 minutes and covers the phone. If anything fails, copy the red error text to Claude.

## Troubleshooting
- **QR code doesn't open the app**: use `npx expo start --tunnel`.
- **No e-mail code arrives**: check spam; Supabase's built-in mailer is limited per hour, so set your own SMTP (supabase/SETUP.md A3).
- **"You don't have permission…"**: you are a Viewer, or you signed in with a different e-mail than the invitation.
- **AI reading / Clara not available**: the 2 functions aren't deployed, or the `ANTHROPIC_API_KEY` secret is missing.
