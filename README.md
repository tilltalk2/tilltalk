# TillTalk

Billing, WhatsApp reminders and offers for Indian retail stores. Many stores, each with its own owner and staff logins.

## How it's built

| Part | Tool | Status |
|---|---|---|
| Database, logins, security rules | Supabase (Postgres), Mumbai region | **Step 1: done (this folder)** |
| Store app (installs on phones from the browser) | React web app in `app/`, hosted on Vercel | **Step 2: core screens done** |
| Staff logins, WhatsApp sending, daily reminders, QR "JOIN" | Supabase Edge Functions | Steps 3–4 |
| Store subscriptions | Razorpay | Step 5 |
| "Ask your shop" | Claude API | Step 6 |

## Step 1: the database

`supabase/migrations/20261217000001_core.sql` creates everything:

- **Stores, owners and staff** (owner / manager / cashier) and **plans** (Free, Starter, Growth, Pro)
- **Customers** (with consent, birthdays, imported history, measurements), **prescriptions**
- **Products** (GST 0 / 5 / 18 / 40%, plus 3% for gold, 1.5% and 0.25% for stones)
- **Bills and bill items**, **offers** with codes, **orders**, **quotes**
- **Messages** (offer vs bill messages, for plan usage), **reminder rules**
- **Cash book** (opening cash, expenses, closing) and **owner alerts**

### Security rules (enforced by the database, not the app)

- A store's data is visible only to that store's owner and staff. Suspended stores are locked out.
- Bills can only be made, edited or cancelled through server functions that work out totals and GST themselves, so a phone can't fake a total.
- Cashiers can't edit or cancel bills, delete customers, change prices, create offers, reopen a closed day or read alerts.
- The owner is alerted when staff give a big discount, edit or cancel a bill, delete a customer or close the day short.
- Only TillTalk (platform admins) can change a store's plan or status. Owners request a change.
- Plan limits (customers, bills, messages) are checked by the database.
- Phones can't record "automatic" WhatsApp messages; only the server can, so usage can't be faked.

### Tests

`tests/run.js` loads the database into a real Postgres and checks 61 rules: stores can't see each other, cashier limits, totals and GST, alerts, orders, quotes, cash book, plan limits and suspension.

```
cd tests && npm install && node run.js
```

## Set it up

See [SETUP.md](SETUP.md).

## Step 2: the store app (`app/`)

Register a store, log in with mobile + password, home (today, month, 14-day chart, credit pending, message usage), new bill (products, other items, GST, discount, offer code, Cash/UPI/Card/Credit, returning-customer lookup), bill receipt (send on WhatsApp, UPI QR, mark paid, edit, cancel), customers (list, search, add, edit, delete), settings (password, plan and usage, plan change request, store profile, products), and the TillTalk admin screen.

Logins: each mobile number becomes a `+` sub-address of the mailbox in `VITE_LOGIN_EMAIL` (Supabase needs a real email domain). Stores never see it. To be replaced by one-time codes on WhatsApp.

Run on a computer: `cd app && npm install && npm run dev`. Put online: see [DEPLOY.md](DEPLOY.md).
