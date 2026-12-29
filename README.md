# NTA CBT Simulator — JEE Main & NEET

A standalone, client-side web application that replicates the official **National Testing Agency (NTA)** Computer-Based Test (CBT) interface used for **JEE Main** and **NEET**. Runs 100% in the browser with `localStorage` persistence, **KaTeX** LaTeX math rendering, multi-user authentication, and a built-in Developer / Admin Console—no backend or paid APIs required.

## Features

- **JEE Main & NEET Modes:** Editable test title, duration, marking scheme (`+4 / -1 / 0`), numerical negative marking toggle, and optional Section A / Section B attempt cap.
- **Manual Question Builder & Bulk Import:** Live KaTeX preview (`$...$`, `$$...$$`), Base64/URL image support, RFC-4180 CSV parser, JSON import/export, and downloadable templates.
- **Authentic NTA CBT Interface:** Live `HH:MM:SS` countdown timer (red warning under 5 min, auto-submit at `00:00:00`), subject tabs, official color-coded palette shapes (`Not Visited`, `Not Answered`, `Answered`, `Marked for Review`, `Answered & Marked for Review`), on-screen numeric keypad, fullscreen toggle, and automatic refresh recovery.
- **Result & Review Analysis:** Score ring, KPI tiles, subject-wise stacked breakdown table, question-by-question Review Mode with filters (`All`, `Correct`, `Incorrect`, `Unattempted`), per-question time tracking, KaTeX explanations, and print/PDF support.
- **Multi-User Auth & Isolation:** Sign up, login (case-insensitive username), Guest Mode, salted SHA-256 password hashing (Web Crypto API with pure-JS fallback), per-user `localStorage` namespaces (`nta_cbt_<username>_*`), profile editing, password change, personal JSON backup/restore, and account deletion.
- **Developer / Admin Console:** Reserved `admin` login, Registered Users table with delete & CSV/JSON export, Forgot Password request queue with one-time 6-digit Reset Codes (SHA-256 hashed) or temporary passwords, and admin password change.

> **Important Security Note:** Before deploying publicly, change `DEFAULT_ADMIN_PASSWORD` in `js/auth.js` (default: `admin123`) so others cannot log into the Admin Console using the default credential.

## Project Structure

```text
index.html          # Main entry point (KaTeX CDN + app views)
css/
  main.css          # Theme tokens, auth, dashboard, editor, admin styles
  cbt.css           # NTA CBT interface, palette shapes, results & print CSS
js/
  utils.js          # HTML escaping, KaTeX helper, CSV parser, modals, toasts
  sample-data.js    # Pre-loaded JEE Main (5Q) & NEET mini demo tests
  storage.js        # Per-user isolated localStorage layer
  auth.js           # SHA-256 hashing, auth gate, profile & reset code flows
  admin.js          # Admin Dashboard, user table, reset queue, exports
  scoring.js        # Evaluation engine (MCQ, Numerical, Section B cap)
  dashboard.js      # Library, editor, manual builder, bulk import/export
  cbt.js            # Full-screen CBT engine & numeric keypad
  results.js        # Scorecard & question-by-question review mode
  app.js            # View router & session recovery
start-server.ps1    # Optional local preview server (Windows PowerShell)
vercel.json         # Optional Vercel static headers config
netlify.toml        # Optional Netlify static publish & headers config
.nojekyll           # Tells GitHub Pages to skip Jekyll processing
.gitignore          # Excludes installers (*.exe), OS junk, node_modules
```

## Running Locally

- **Quickest:** Double-click `index.html` to open directly in any modern browser.
- **Local HTTP server (Windows PowerShell):**
  ```powershell
  .\start-server.ps1
  ```
  Then open `http://127.0.0.1:8765/`.

## Deploying for Free (24/7 HTTPS)

This is a **zero-build static site**:
- **Build Command:** *(none / leave empty)*
- **Output / Publish Directory:** `.` *(root directory)*
- **Environment Variables:** *(none required)*

Push the repository to GitHub (excluding `*.exe` via `.gitignore`) and connect it to **Vercel**, **Netlify**, or **GitHub Pages** for free 24/7 HTTPS hosting with automatic deployments on every push.

## About `localStorage` vs. Cloud Sync

All accounts, custom tests, active exam timers, attempt history, and password reset requests are currently stored inside each visitor's browser via `localStorage`. Because there is no backend:
- Data stays private on the device/browser where it was created.
- Users signing up on *different* phones/computers will not appear in your local Admin Console automatically.
- To share accounts, tests, and reset requests across all devices in real time, connect a free backend service such as **Firebase** (Auth + Firestore) or **Supabase** (Auth + Postgres).
