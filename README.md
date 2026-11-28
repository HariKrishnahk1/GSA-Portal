# Google Student Ambassador Portal 2026

A full-stack Next.js, TypeScript, Tailwind CSS, and Supabase portal for managing Google Student Ambassador 2026 surveys, verified Google Forms attendance, live Excel eligibility sync, and automated PDF certificate generation.

---

## Key Features

- **Passwordless Email-Only Ambassador Login (Excel Source of Truth):**
  - No OTP, no ambassador passwords, and no public registration/sign-up.
  - Authenticates ambassadors strictly against your live Excel spreadsheet (`Email ID`, `Full Name`, `Mobile Number`, `College Name`, `Department`).
  - Supports direct `.xlsx`/`.csv` URLs, Google Sheets URLs, and Microsoft OneDrive / SharePoint links (via Microsoft Graph API or public download links).
- **Protected Special Admin Login:**
  - Dedicated administrator account (`ADMIN_EMAIL`) reveals an Admin Password prompt after email entry and verifies against a server-side `ADMIN_PASSWORD_HASH`.
  - Protected with HTTP-only HMAC-signed session cookies, rate limiting, CSRF origin verification, and audit logging.
- **Ambassador Dashboard & Floating Reference Popup:**
  - Displays registered profile details, **Pre Survey** (always unlocked), **Post Survey** (locked until Admin unlocks), and **Certificate** (automatically unlocked only after both surveys are backend-verified).
  - Includes a collapsible/minimizable floating **Ambassador Info Popup** displaying `GID NO: 12240` and `Ambassador Mail ID: harikrishnadk2007@gmail.com` with one-click Copy buttons.
- **Verified Google Forms Attendance Tracking:**
  - Uses Google Apps Script `onFormSubmit` installable triggers on the Pre Survey and Post Survey response Google Sheets to notify `/api/webhooks/google-forms` with `GOOGLE_WEBHOOK_SECRET`.
  - Clicking survey links or visiting `/survey-confirmation` **never** marks attendance.
- **Automated Certificate Generation:**
  - Admin uploads PNG, JPG/JPEG, or PDF certificate templates, visually adjusts placement for Full Name, Certificate ID, and Issue Date, and eligible ambassadors download personalized PDFs stored in private Supabase Storage.
- **Admin Console (`/admin`):**
  - Overview metrics & audit logs, searchable/filterable Ambassador Management + Excel export, Live Excel URL config & Sync button, Survey lock/unlock & URL management + Attendance Excel export, and Certificate Template & Placement studio.

---

## Security Architecture & Important Limitation

- **Ambassador Email-Only Login Limitation:** By design requirement, ambassadors log in with only their registered email address (without OTP or passwords). Because email ownership is not cryptographically verified at login, anyone who knows an eligible ambassador's email address can open that ambassador's dashboard. All administrative actions, Excel credentials, webhook secrets, Supabase service-role keys, and certificate generation controls remain strictly separated and protected server-side.
- **Zero Client-Side Secrets:** `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `GOOGLE_WEBHOOK_SECRET`, and `EXCEL_ACCESS_TOKEN` / Azure credentials are never exposed to the browser.
- **Supabase Row Level Security (RLS):** All database tables have RLS enabled with deny-all policies for `anon` and `authenticated` public keys. All queries execute server-side through the Next.js API using `SUPABASE_SERVICE_ROLE_KEY`.

---

## Local Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Supabase Database & Storage

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard and execute the migration script in `supabase/migrations/001_initial_schema.sql`.
3. Create a **private** Storage bucket named `gsa-certificates` (or let the portal auto-create it on first template upload).

### 3. Generate Admin Password Hash & Environment Variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Generate the secure `scrypt` password hash for your admin password (`0221`):

```bash
node scripts/hash-password.mjs "0221"
```

Copy the output (`scrypt:...`) into `ADMIN_PASSWORD_HASH` in `.env.local`.

Generate random 64-character hex secrets for `SESSION_SECRET` and `GOOGLE_WEBHOOK_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Fill in:
- `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` & `SUPABASE_SERVICE_ROLE_KEY` (Supabase -> Settings -> API)
- `ADMIN_EMAIL=harikrishnadk2007@gmail.com`
- `ADMIN_PASSWORD_HASH=<generated scrypt hash>`
- `AMBASSADOR_EXCEL_URL=<your live Excel / SharePoint / OneDrive / Google Sheets URL>`
- *(If SharePoint/OneDrive requires auth)* `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` (or `EXCEL_ACCESS_TOKEN`)
- `GOOGLE_PRE_SURVEY_SHEET_ID` & `GOOGLE_POST_SURVEY_SHEET_ID`
- `GOOGLE_WEBHOOK_SECRET`
- `NEXT_PUBLIC_APP_URL=http://localhost:3000`

### 4. Run Locally & Run Tests

```bash
npm run test
npm run lint
npm run build
npm run dev
```

---

## Google Forms & Apps Script Integration

Complete setup instructions and scripts for both surveys are located in:
- `google-apps-script/pre-survey-webhook.gs`
- `google-apps-script/post-survey-webhook.gs`
- `google-apps-script/SETUP_GUIDE.md`

---

## Deployment on Render

This repository includes `render.yaml` configured for Render Web Services:

1. Push this repository to GitHub/GitLab.
2. In Render, click **New -> Blueprint** (or **Web Service**) and connect your repository.
3. Verify settings:
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm run start`
   - **Health Check Path:** `/api/health`
4. Set all environment variables from `.env.example` in the Render Dashboard (especially `NEXT_PUBLIC_APP_URL` set to your `https://<app>.onrender.com` URL).
5. Deploy, log in to `/admin`, verify your Excel sync, upload your certificate template, and configure your two Google Apps Script webhooks pointing to `https://<app>.onrender.com/api/webhooks/google-forms`.
