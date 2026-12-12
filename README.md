# Caisse Claire for iPhone

A native SwiftUI app for petty cash in a Restaurant and  Shops: cash advances to educators, receipts (factures), change returned, reimbursements, cash counts, a receipt scanner, and Clara, the AI assistant. French by default, with Lëtzebuergesch, Deutsch and English.

The app needs its own small backend because it no longer runs inside Claude:

| Piece | What it does | Where |
| --- | --- | --- |
| `ios/` | The iPhone/iPad app (iOS 17+), Xcode project | Your Mac |
| `supabase/migrations/` | Database, permissions, audit rules, receipt storage | Supabase (EU region) |
| `supabase/functions/read-receipt` | Reads a receipt photo with Claude | Supabase Edge Functions |
| `supabase/functions/ask-clara` | Clara answers questions about the cash book | Supabase Edge Functions |

The Anthropic API key lives only on the server. The app holds only the public Supabase "anon" key, and the database's row-level security decides what each person can see and do.

---

## Part A: the backend (about 20 minutes)

### 1. Create the Supabase project
1. Sign up at https://supabase.com and click **New project**.
2. Choose the region **Central EU (Frankfurt)**, which keeps the data in the EU (GDPR), and a strong database password.

### 2. Create the database
1. Open **SQL Editor → New query**.
2. Paste all of `supabase/migrations/0001_init.sql` and click **Run**.
3. Do the same with `supabase/migrations/0002_storage.sql`.

### 3. Sign-in by e-mail code (no passwords)
1. **Authentication → Sign In / Providers → Email**: enabled, "Confirm email" on.
2. **Authentication → Email Templates → Magic Link**: replace the body so it contains the code, for example:
   ```
   <h2>Caisse Claire</h2>
   <p>Votre code de connexion / Ären Code / Ihr Code / Your code:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   ```
3. For real use, set your own mail server under **Authentication → SMTP Settings**. Supabase's built-in sender is limited to a few e-mails per hour.

### 4. Deploy the two AI functions
On your Mac, in Terminal:
```bash
brew install supabase/tap/supabase       # once
cd path/to/caisse-claire-ios/supabase
supabase login
supabase link --project-ref YOUR-PROJECT-REF   # the id in your project URL
supabase functions deploy read-receipt
supabase functions deploy ask-clara
```
(No Terminal? In the dashboard, **Edge Functions → Deploy a new function → Via editor**: name it `read-receipt`, paste `functions/read-receipt/index.ts`, then do the same for `ask-clara`.)

### 5. Add the Anthropic key (server only)
1. Create a key at https://console.anthropic.com → API Keys. Set a monthly spending limit there.
2. In Terminal: `supabase secrets set ANTHROPIC_API_KEY=sk-ant-...`
   (or Dashboard → **Edge Functions → Secrets**).
3. Optional: `RECEIPT_MODEL` (default `claude-haiku-5-5`) and `CLARA_MODEL` (default `claude-sonnet-5-5`).

### 6. Copy two values for the app
**Project Settings → API**: the **Project URL** and the **anon public** key.

---

## Part B: the iPhone app in Xcode

1. Open `ios/CaisseClaire.xcodeproj` in Xcode 15 or newer. Xcode downloads the `supabase-swift` package by itself. If it doesn't: **File → Packages → Resolve Package Versions**.
2. Open `CaisseClaire/App/Config.swift` and paste the Project URL and anon key.
3. Select the **CaisseClaire** target → **Signing & Capabilities**:
   - **Team**: your Apple ID. A free "Personal Team" is enough to run it on your own iPhone.
   - **Bundle Identifier**: make it unique, e.g. `lu.yourname.caisseclaire`.
4. Choose an iPhone simulator and press **Run (⌘R)**.
   - The simulator has no document camera, so use "Choose from photos".
5. On your real iPhone: plug it in, select it as the run destination and press Run. The first time, on the iPhone go to **Settings → General → VPN & Device Management** and trust your developer certificate.

First launch:
1. Sign in with your e-mail and the 6-digit code.
2. Create your structure (you become its responsible/admin).
3. **Settings (⚙︎)**: set the budget and limit per advance, then invite educators by e-mail as **Educator (contributor)** and your manager as **Viewer**. They get access as soon as they sign in with that address.
4. **Alimenter la caisse** with the opening cash, and you're running.

### What is in the app

| Tab | |
| --- | --- |
| Vue d'ensemble | Balance, 4 key figures, Scan button, actions, alerts, open advances, spending by category and code |
| Reçus | Document-camera scanner (edge detection, several receipts at once), photo import, receipt cards To link / Linked |
| Livre de caisse | Every movement with running balance; filters, search, all months; share as CSV for the accountant |
| Équipe | Per educator code: advanced, spent, change, paid back, gap, open, missing receipts |
| Clara | The assistant, answering in the app's language |

- **Receipt scanning:** after a scan the server reads total, date, shop and receipt number with Claude, the app proposes the matching entry, and one tap settles or links it. If the AI is unreachable, the phone reads the total itself (Apple Vision, offline).
- **Offline:** the last data loaded is kept on the phone (encrypted by iOS file protection) and shown when there is no connection.
- **GDPR:** only educator codes are stored, and full names are refused by both the app and the database.
- **Audit:** nothing can be deleted. Entries are voided with a reason, and amounts can't be changed after they are saved. Gaps and reimbursements are computed by the server, and a gap or a count difference needs a note.

---

## Part C: TestFlight and the App Store

1. Join the **Apple Developer Program**: https://developer.apple.com/programs/ (paid yearly membership).
2. In Xcode: **Product → Archive → Distribute App → App Store Connect**.
3. In App Store Connect, add colleagues as **TestFlight** testers for the pilot.
4. For App Store review you need three things:
   - A **demo account**: an e-mail inbox the reviewer can use, plus a demo structure. Explain the e-mail code sign-in in the review notes.
   - A **privacy policy URL**.
   - The **App Privacy** answers: e-mail address, photos, other financial info; linked to the user; no tracking. These match `PrivacyInfo.xcprivacy`.

---

## Moving from the Claude version

The pilot data is small (2 advances and 1 receipt), so re-entering it by hand is quickest. Use the same codes, **TO** and **SI**.

## What was tested, and what still needs your Mac

| Part | Check | Result |
| --- | --- | --- |
| Database & permissions | Run on PostgreSQL 16 with Supabase's auth/storage functions simulated: admin, contributor, viewer, stranger | Pass: 35 checks (roles, full names refused, immutable amounts, server-computed gap and reimbursement, no deletes, void needs reason, storage paths per structure) |
| AI functions | Type-checked with Deno 2.9; Clara simulated end to end with a fake database and fake Claude answers | Pass: balance 245,00 €, gap 2,60 €, same alerts as the web app |
| iPhone app | Swift syntax check of all 13 files; Xcode project file parsed, all 21 file references resolved | Pass |
| iPhone app | **Compile and run** | **Not done:** no Swift compiler was available here. The first build happens in your Xcode. |

If Xcode shows errors on the first build (most likely a small difference in the `supabase-swift` version's function names), copy the error lines to Claude and they'll be fixed quickly.

## Troubleshooting
- **"No such module 'Supabase'"**: File → Packages → Reset Package Caches, then build again.
- **No e-mail arrives**: check the spam folder; the built-in sender's hourly limit may be reached, so set your own SMTP (A3).
- **"You don't have permission…"**: your role is Viewer, or you were invited with another e-mail address.
- **Clara / AI reading says it isn't available**: the functions are not deployed or `ANTHROPIC_API_KEY` is missing (A4–A5).
- **Use XcodeGen instead of the project file** (optional): `brew install xcodegen && cd ios && xcodegen` uses `ios/project.yml`.
