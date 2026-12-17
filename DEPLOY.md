# Put TillTalk online (about 20 minutes)

You'll put the code on **GitHub** (a safe home for it) and let **Vercel** turn it into a website. Both are free to start. After this, every change I make is: upload the new files to GitHub, and Vercel updates the site by itself.

## 1. Put the code on GitHub

1. Sign in at **github.com**.
2. Click **+** (top right) → **New repository**.
   - **Repository name:** `tilltalk`
   - Choose **Private**.
   - Tick **Add a README file**.
   - Click **Create repository**.
3. On the new repository page, click **Add file** → **Upload files**.
4. Unzip `TillTalk.zip` on your computer. Open the `tilltalk-app` folder, select **everything inside it** (the `app`, `supabase` and `tests` folders and the `.md` files) and drag it onto the GitHub page.
   - If your computer hides files starting with a dot: the `app` folder has a file called `.env` that must be uploaded too. On Mac press **Cmd+Shift+.** in Finder to show it; on Windows tick **View → Hidden items**.
5. Scroll down and click **Commit changes**. Wait until the upload finishes.

## 2. Put it online with Vercel

1. Go to **vercel.com** → **Sign up** → **Continue with GitHub**.
2. Click **Add New…** → **Project**.
3. Find `tilltalk` in the list and click **Import**. (If it's not listed, click **Adjust GitHub App Permissions** and allow the `tilltalk` repository.)
4. Next to **Root Directory**, click **Edit**, choose the **app** folder, and click **Continue**.
5. **Framework Preset** should say **Vite**. Leave everything else as it is.
6. Click **Deploy**. Wait 1–2 minutes.
7. You'll get a link like `https://tilltalk-abc123.vercel.app`. That's your app.

## 3. Tell Supabase where the app lives

1. In Supabase: **Authentication** → **URL Configuration**.
2. Set **Site URL** to your Vercel link (for example `https://tilltalk-abc123.vercel.app`) and click **Save**.

## 4. Try it on your phone

1. Open your Vercel link on your phone.
2. Tap **Register a new store** and make a real test store.
3. **Install it like an app:**
   - **Android (Chrome):** tap **⋮** → **Add to Home screen** (or **Install app**).
   - **iPhone (Safari):** tap **Share** → **Add to Home Screen**.

## 5. Log in as the TillTalk admin

On the login screen, type your **admin email** (the one from SETUP.md step 4) in the mobile number box, with your password. You'll see the **TillTalk admin** screen with every store, its plan and usage.

## Updating later

When I send new files, go to your `tilltalk` repository on GitHub → **Add file** → **Upload files**, drag in the changed files (keeping the same folders), and **Commit changes**. Vercel rebuilds the site automatically in about a minute.
