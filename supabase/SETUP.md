# Caisse Claire backend setup (Supabase)

Used by both the iPhone/Android app and the native iOS app.

## Part A: the backend (about 20 minutes)

### 1. Create the Supabase project
1. Sign up at https://supabase.com and click **New project**.
2. Choose the region **Central EU (Frankfurt)**, which keeps the data in the EU (GDPR), and a strong database password.

### 2. Create the database
1. Open **SQL Editor → New query**.
2. Paste all of `supabase/migrations/0001_init.sql` and click **Run**.
3. Do the same with `supabase/migrations/0002_storage.sql`, then `supabase/migrations/0003_business.sql` (shops, supermarkets, logistics: tills, stock, supplier invoices, cash on delivery).
   Already running version 1.0? Just run `0003_business.sql`: existing structures stay Maison Relais and keep all their data.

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
