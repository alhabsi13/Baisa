# Baisa — بيسة
Baisa is a private personal finance app for iPhone. It is free and works offline. It has no account, no server, no ads and no subscription. Your financial data is stored only on your phone. It leaves the phone only when you export a backup yourself.

Baisa is a **Progressive Web App (PWA)**. It is a small website that you install from Safari with "Add to Home Screen". It then runs full-screen, like a native app. This is the only approach that needs **no paid Apple Developer account**. A free Xcode install of a native app expires after 7 days and has to be reinstalled from a Mac.

---

## 1. Install it on your iPhone (free, about 10 minutes, one time only)

The app files need a free HTTPS web address. Safari needs one to install the app and to allow Face ID. **GitHub Pages** is free and works from the iPhone alone.

> **Privacy note:** Free GitHub Pages needs the repository to be public. Only the *app code* is public. Your financial data is never uploaded anywhere: it is stored only in Safari's storage on your phone.

### Option A: GitHub Pages from your iPhone
1. Save `baisa.zip` to the **Files** app, then tap it to unzip it. A `baisa` folder appears.
2. In Safari, go to **github.com** and create a free account.
3. Tap **aA → Request Desktop Website**. The mobile site hides the upload button.
4. Tap **+ → New repository**. Name it `baisa`, choose **Public**, tick **Add a README**, then tap **Create repository**.
5. Tap **Add file → Upload files → choose your files**. Open the unzipped `baisa` folder and select **every file in it**: `index.html`, `app.js`, `calc.js`, `db.js`, `i18n.js`, `charts.js`, `styles.css`, `sms.js`, `statement.js`, `pdf.min.mjs`, `pdf.worker.min.mjs`, `pdfjs-LICENSE.txt`, `sw.js`, `manifest.webmanifest` and the three `.png` icons. The `tests` folder is optional. Tap **Commit changes**.
6. Go to **Settings → Pages**. Under *Build and deployment*, set **Source: Deploy from a branch** and **Branch: main / (root)**, then tap **Save**.
7. Wait 1–2 minutes and refresh the page. Your address appears there: `https://YOUR-USERNAME.github.io/baisa/`
8. Open that address in **Safari**. Tap **Share → Add to Home Screen → Add**.
9. From now on, open Baisa **from the Home Screen icon**. It works offline from the first launch.

### Option B: from a computer (Cloudflare Pages or Netlify, both free)
- **Netlify Drop:** go to app.netlify.com/drop and drag the unzipped folder onto the page.
- **Cloudflare Pages:** go to Workers & Pages → Create → Pages → *Upload assets* and drag the folder.

Then do steps 8–9 above on the iPhone.

> Always use the Home Screen icon, not a Safari tab. Apps on the Home Screen keep their storage permanently. Safari can clear the data of ordinary websites you haven't visited for 7 days.

---

## 2. First launch
- Choose **English** or **العربية**. You can switch any time in Settings, and the layout flips to right-to-left.
- Optional: tick **Add sample data** to explore with three months of realistic OMR data. To start clean afterwards, use **Settings → Erase all data**.
- **Settings → Starting balance:** enter the money you already have, so the available balance is right.
- **Settings → Security → App lock:** choose a 4–6 digit passcode, then turn on **Face ID**.

---

## 3. Features at a glance
| Area | What you can do |
|---|---|
| **Home** | Available balance, income, expenses and savings this month, today/week/month spending, daily average, smart month-end projection, savings rate, comparison with the same point last month, budget use, upcoming payments, category donut, daily chart, 6-month income vs expenses, 12-month trend, history table |
| **Transactions** | Add, edit or delete expenses and income, 24 categories, notes, dates, receipt photos (camera or library, compressed), any currency with its exchange rate stored, search, filters by type, period or category, "Repeat" to make a transaction recurring. Deleting asks first and offers **Undo** |
| **Recurring** (inside Transactions) | Subscriptions, bills, salary and allowances: weekly, every 2 weeks, monthly, quarterly or yearly. Each can be recorded automatically or marked paid by hand. Shows monthly and yearly cost and exports reminders to Calendar |
| **Budgets** | Monthly limits per category, coloured progress bars (green, amber at your warning %, red when over), "≈ x/day left", income allocation (allocated vs unallocated), unbudgeted spending, copy last month, automatic carry-over |
| **Savings** | Multiple goals with icon, colour, target and deadline. Add money, withdraw or set a balance. Progress %, amount needed per month or week, ETA at your current pace, on-track status, activity history |
| **Settings** | Language, dark/light/system theme, week start, currencies and rates, app lock and Face ID, notifications, categories, spaces, backup/restore, CSV export, erase |

**How the balance works:** available balance = starting balance + all income − all expenses − money moved into savings goals. Withdrawing from a goal returns that money to the available balance.

---

## 3b. Import from bank SMS (instead of typing)
iPhone does not let any app read your text messages, whether it is a web app or a native one. Baisa therefore uses the free **Shortcuts** app to collect bank messages into a file automatically. You then import that file with one tap. The messages are read on your phone only.

**One-time setup (about 3 minutes)**
1. Open **Shortcuts** → **Automation** → **+** → **Message**.
2. Under **Message Contains**, type `OMR`. Alternatively, pick your bank as **Sender**, which needs the bank saved as a contact. Choose **Run Immediately**, then **Next**.
3. Tap **New Blank Automation** and add the action **Append to Text File**.
4. In its text field, insert the **Shortcut Input** variable. Add a new line containing `-----` (five dashes).
5. Set the file path to `Baisa/inbox.txt`, turn on **Make New Line**, and tap **Done**.
6. If your bank writes in Arabic, make a second automation that uses **Message Contains** `ر.ع`.

**Importing**
- On the **Home** screen, tap **Sync bank SMS** → pick *iCloud Drive › Shortcuts › Baisa › inbox.txt*. (Also available under Transactions → Import → Open inbox file.) If there's nothing new, Baisa says “All caught up”.
- Baisa lists the transactions it found. For each one it shows the amount, currency, shop, date, expense or income, and a suggested category. Tap an amount to switch expense ↔ income, change a category if needed, then tap **Import**.
- Messages you already imported are skipped automatically, so importing the same file again is safe. Delete `inbox.txt` in Files now and then to keep it small.
- **Quick alternative without the automation:** copy one or more bank messages, then tap **SMS → Paste → Read messages**.

**What it understands:** English and Arabic wording for debits, purchases, ATM withdrawals, transfers out, credits, salary, refunds and transfers in. It handles OMR/RO/ر.ع and other currencies, and amounts with thousands separators. Dates can be day-first (`03/12/2026`), month names (`04-Dec-26`) or ISO (`2026-12-03`). Available-balance figures are ignored, and so are OTP codes and declined or failed transactions. Shop categories are guessed from names such as Lulu, Talabat, Shell or Omantel. When you change a category, Baisa remembers it for that shop next time.

If a message from your bank is not recognised, the parser is in `sms.js`, and you can add the bank's exact wording to `tests/sms.test.js`.

---

## 3c. Import a bank statement (PDF or CSV)
This is the fastest way to bring in a whole month at once. It was tested on a Bank Muscat *Statement of Account* PDF, and also reads CSV files and statement text that you copy and paste.

1. Download your statement from your bank's app or email, and save it to **Files**.
2. In Baisa, go to **Transactions → Import → Import bank statement (PDF or CSV)**, then pick the file.
3. Baisa shows the bank, the statement period, and how many transactions it found. It also shows **"✓ Running balance verified"**: every row has been checked against the statement's balance column, so no amount was misread.
4. Review the list:
   - **Transfers between your own accounts** (transfers in your own name) are unticked, so they don't count as spending or income.
   - **Possible duplicates** are unticked too. These are transactions you already entered by hand or imported from SMS (same amount, within 2 days).
   - Change a shop's category once, and every other row from the same shop updates to match. Baisa also remembers it for future imports.
5. Tap **Import**. Importing the same statement again only adds new transactions; anything already imported is skipped.

Notes:
- The PDF is read on your phone by **pdf.js**, Mozilla's free, open-source PDF reader (Apache 2.0 licence, included as `pdf.min.mjs` and `pdf.worker.min.mjs`). Nothing is uploaded.
- **Password-protected statements:** Baisa asks for the password.
- **Scanned statements** (pictures of paper) have no readable text. Download the PDF again from the bank's app instead.
- Your balance in Baisa won't exactly match one bank account if you leave out transfers to your other accounts. That is intended: Baisa tracks your spending, not just one account.

---

## 4. Back up and restore your data
Your data is stored in Safari's storage on the phone. **If you delete the Home Screen app, or clear Safari website data, the data is gone.** Make a backup regularly. The app reminds you after 14 days.

**Back up:** Settings → **Back up now (JSON)** → **Save to Files**. Choose iCloud Drive, so the backup is also kept off the phone. Receipt photos are included unless you turn that off.

**Restore:** Settings → **Restore from backup** → pick the `.json` file. You then choose one of two options:
- **Merge:** adds the records in the backup to what you have. Records with the same ID are updated.
- **Replace everything:** the phone then matches the backup exactly. You can **Undo** right after.

Your passcode and Face ID settings are never stored in backups.

**Spreadsheet:** Settings → **Export transactions (CSV)** opens in Numbers or Excel. Arabic text is preserved.

**Moving to a new iPhone:** install the app on the new phone (steps 8–9), then restore your latest backup.

---

## 5. Honest limitations and the free alternatives used
| Requirement | Limitation on iPhone | What Baisa does instead |
|---|---|---|
| Face ID | Web apps can't call Face ID directly | Uses the standard **WebAuthn/passkey** system, which shows the real Face ID prompt (iOS 16+). If it is ever unavailable, the passcode still works. The lock **hides the app** but does not encrypt the data. Your iPhone's own passcode and device encryption protect the data at rest. |
| Local notifications before payment dates | iOS web apps cannot schedule notifications while closed | (1) Alerts appear on Home, and as iOS notifications **when you open the app** (allow notifications in Settings; needs iOS 16.4+ and the Home Screen install). (2) **"Add reminders to Calendar"** exports an `.ics` file with alarms. iOS Calendar then reminds you on time even when Baisa is closed. Export it again after you add or change subscriptions. |
| Automatic exchange rates | Needs internet | "Update rates online" uses two free, key-less services (open.er-api.com, then the jsDelivr currency API as a fallback). Built-in rates for the GCC currencies follow their fixed USD pegs, and you can edit any rate by hand. Each transaction keeps the rate it was recorded with, so later rate changes never alter old totals. |
| Recurring items "automatically" recorded | Web apps don't run in the background | Due items are recorded the next time you open the app, with their correct dates. |
| Shared finances | Syncing needs a server | **Spaces** keep separate books, for example a household, a trip or a project. To share one, use **Export this space** and send the file. The other person restores it with **Merge**. All records carry a `spaceId`, so real syncing can be added later without changing the data. |

---

## 6. Making changes later
All the code is plain HTML, CSS and JavaScript. There is no build step: edit a file, upload it, done.

| File | Contains |
|---|---|
| `index.html` | Page shell and the order the scripts load in |
| `styles.css` | All styling. Colours are CSS variables at the top (`--accent`, `--inc`, `--exp`, …) |
| `app.js` | Screens (`VIEWS.home`, `.transactions`, `.budgets`, `.savings`, `.settings`), forms (`FORMS`), buttons (`A`), settings changes (`CHG`), backups, lock, sample data |
| `calc.js` | All money and date maths, kept pure and tested (`tests/calc.test.js`) |
| `db.js` | IndexedDB storage (stores: transactions, categories, budgets, goals, goalEntries, recurring, receipts, spaces, meta) |
| `i18n.js` | All English and Arabic text and currency names |
| `charts.js` | Small SVG chart helpers (donut, bars, area, ring) |
| `statement.js` | Bank statement reader: PDF table layout, CSV and pasted text, with running-balance check (tests in `tests/statement.test.js`) |
| `pdf.min.mjs`, `pdf.worker.min.mjs` | Mozilla pdf.js (Apache 2.0, see `pdfjs-LICENSE.txt`), loaded only when you import a PDF |
| `sms.js` | Bank SMS parser: amounts, currency, merchant, date, type and category guess (tests in `tests/sms.test.js`) |
| `sw.js` | Offline cache |

**Common edits**
- **Add a default category:** add a row to `DEFAULT_CATS` in `app.js`, and its name under `cat:` in both languages in `i18n.js`. Existing installs can simply use *Settings → Manage categories*.
- **Change a word or translation:** edit `i18n.js`.
- **Change colours:** edit the variables at the top of `styles.css`.
- **Add a currency:** add it to `CURRENCY_NAMES` in `i18n.js` (and optionally to `DEFAULT_RATES` in `app.js`).

**⚠️ Every time you change files:** open `sw.js` and change `VERSION` (for example to `'baisa-v1.0.1'`), then upload. Otherwise the phone keeps serving the old cached copy. After uploading, open the app, close it fully, and open it again to load the update.

**Run the tests** on any computer with Node.js: `node tests/calc.test.js`, `node tests/sms.test.js` and `node tests/statement.test.js`

**Data format:** backups are readable JSON (`{ app: "baisa", format: 1, data: { transactions: [...], ... } }`). Amounts are stored in their original currency, together with `rate` and `baseAmount` (OMR, 3 decimals).
