# Google Apps Script Setup Guide (Pre Survey & Post Survey)

Follow these steps separately for **both** the Pre Survey Google Form and the Post Survey Google Form so that real form submissions are automatically verified by the Google Student Ambassador Portal backend.

---

## Step 1: Ensure Email Collection is Enabled on the Google Form

The portal matches submissions to ambassadors by their normalized email address.

1. Open your Google Form in edit mode.
2. Go to **Settings -> Responses -> Collect email addresses**.
3. Choose **Verified** (recommended if respondents sign in with Google) or **Responder input** (if respondents type their email), **OR** add a mandatory Short Answer question titled `Email Address` with Response Validation -> Text -> Email.
4. Confirm that your linked Google Sheet has an `Email Address` column (or set `EMAIL_COLUMN_HEADER` in Step 4 to match your exact column title).

---

## Step 2: Link the Google Form to a Google Sheet

1. In the Google Form, click the **Responses** tab.
2. Click **Link to Sheets** -> **Create a new spreadsheet** (or select your existing response sheet).
3. Copy the Spreadsheet ID from the URL (`https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`) and save it in your Render environment variables:
   - `GOOGLE_PRE_SURVEY_SHEET_ID` for Pre Survey
   - `GOOGLE_POST_SURVEY_SHEET_ID` for Post Survey

---

## Step 3: Add the Apps Script to Each Response Sheet

1. Open the **Pre Survey** linked Google Sheet.
2. Click **Extensions -> Apps Script**.
3. Delete any boilerplate `myFunction()` code and paste the entire contents of `google-apps-script/pre-survey-webhook.gs`.
4. Save the project (e.g., `GSA Pre Survey Webhook`).
5. Repeat this exact process for the **Post Survey** linked Google Sheet using `google-apps-script/post-survey-webhook.gs`.

---

## Step 4: Configure Script Properties

In **each** Apps Script project:

1. Click the **Project Settings** gear icon on the left sidebar.
2. Scroll down to **Script Properties** -> **Add script property**.
3. Add:
   - `PORTAL_WEBHOOK_URL`: `https://<your-render-domain>/api/webhooks/google-forms`
   - `GOOGLE_WEBHOOK_SECRET`: `<same secret configured in Render GOOGLE_WEBHOOK_SECRET>`
   - *(Optional)* `EMAIL_COLUMN_HEADER`: Only needed if your email column has a non-standard header name.

---

## Step 5: Create the Installable `onFormSubmit` Trigger

> **Important:** Simple triggers cannot call external URLs (`UrlFetchApp.fetch`). You MUST create an **installable** trigger.

1. In the Apps Script editor, click the **Triggers** clock icon on the left sidebar.
2. Click **+ Add Trigger** (bottom right).
3. Configure:
   - **Choose which function to run:** `onFormSubmit`
   - **Choose which deployment should run:** `Head`
   - **Select event source:** `From spreadsheet`
   - **Select event type:** `On form submit`
4. Click **Save** and authorize the requested Google permissions (`UrlFetchApp` and `SpreadsheetApp`).

---

## Step 6: Configure Return-to-Portal Experience in Google Forms

Google Forms does not natively support automatic HTTP redirects after submission. To guide ambassadors back to the portal confirmation screen:

1. In Google Form **Settings -> Presentation -> Confirmation message**, click **Edit**.
2. Paste:
   ```
   Thanks for completing this form! Your response has been submitted for verification.
   Return to your Ambassador Portal: https://<your-render-domain>/survey-confirmation?type=pre
   ```
   *(Use `?type=post` for the Post Survey form.)*

> **Security Note:** Visiting `/survey-confirmation` only displays a confirmation UI — it **never** marks attendance. Attendance is recorded strictly when the backend receives and verifies the signed Google Apps Script webhook from the actual form submission.
