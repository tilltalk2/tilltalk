# Set up the TillTalk database (about 15 minutes)

You need a free Supabase account. Nothing here costs money until you choose a paid plan.

## 1. Create the project

1. Go to **supabase.com** and sign in.
2. Click **New project**.
3. Fill in:
   - **Name:** `tilltalk`
   - **Database password:** click **Generate a password**, then save it in a password manager. You'll rarely need it, but you can't see it again.
   - **Region:** **South Asia (Mumbai)**. This keeps customer data in India and makes the app faster for your stores.
4. Click **Create new project** and wait 1–2 minutes.

## 2. Load the database

1. In the left menu, open **SQL Editor**.
2. Click **New query**.
3. Open `supabase/migrations/20261217000001_core.sql` from this folder in any text editor (Notepad is fine). Select everything and copy it.
4. Paste it into the SQL Editor and click **Run**.
5. You should see **Success. No rows returned.** If you see an error, copy the message and send it to me.

To check it worked, open **Table Editor**. You should see tables such as `stores`, `customers`, `bills` and `plans`. Open `plans` and you'll see Free, Starter, Growth and Pro.

## 3. Turn on login settings

1. Open **Authentication** → **Sign In / Providers**.
2. Make sure **Email** is on. (The first version signs in with mobile number + password. We switch to one-time codes on WhatsApp later.)
3. Turn **Confirm email** off. Stores sign in with their mobile number, not a real email address.

## 4. Make yourself the TillTalk admin

1. Open **Authentication** → **Users** → **Add user** → **Create new user**.
2. Use your own email and a strong password. Tick **Auto Confirm User**.
3. Click on the new user and copy its **User UID** (a long code like `3f6b…`).
4. Go back to **SQL Editor** → **New query**, paste this (with your UID), and click **Run**:

```sql
insert into platform_admins (user_id) values ('PASTE-YOUR-USER-UID-HERE');
```

## 5. Send me two values for the next step

Click **Connect** at the top of your project page (or open **Project Settings → API Keys**) and find:

- **Project URL** (like `https://abcd1234.supabase.co`)
- **Publishable key** (starts with `sb_publishable_`)

These two are safe to share, because the security rules protect the data. **Never share the secret key (`sb_secret_…`) with anyone, including me.** Later it goes straight into Supabase settings.

## 6. Run the second database file

In **SQL Editor** → **New query**, paste `supabase/migrations/20261217000002_customer_stats.sql` and click **Run**. It adds customer totals and lets the sign-up page show your plans.

## Changing plans and prices later

Plans live in the `plans` table. Change prices and limits there (Table Editor → `plans`), or later from the admin screen in the app.

## 7. Deploy the "staff" server function (for staff logins and password resets)

1. Open `supabase/functions/staff/index.ts` in your GitHub repository and click **Copy raw file** (top right of the file).
2. In Supabase: **Edge Functions** → **Deploy a new function** → **Via Editor**.
3. Name the function exactly `staff`.
4. Delete the example code in the editor, paste the copied code, and click **Deploy function**. Wait for the success message (10–30 seconds).

You don't need to add any keys: the function reads Supabase's secret key itself, inside Supabase.
