# DIAGRENT

Public website for DIAGRENT, hosted on GitHub Pages.

## Current state
- Public landing page rebuilt with responsive navigation and the agreed navy / white / yellow visual identity.
- Correct public contact details: diagrent@gmail.com, 536 277 162, Grodzisk Wielkopolski.
- Sections: home, equipment categories, thermal imaging service, rental rules, about, FAQ and contact.
- No fake products, invented prices or fabricated availability are displayed.
- Supabase schema and initial Edge Functions are prepared in this branch. They are not deployed or connected to the public site yet. The administrator panel, calendar and public forms still need implementation and integration.

## Publish
Review and merge the pull request into `main`. GitHub Pages should deploy the main branch from the repository root.

## Supabase setup
1. Create a Supabase project on the free tier.
2. Run `supabase/schema.sql` in Supabase SQL Editor.
3. Create Storage buckets and policies. The SQL setup used for this project creates:
   - `product-images` (public images)
   - `service-attachments` (private customer attachments)
4. Create the first admin user in Supabase Auth, then insert that user's UUID into `public.profiles` with role `admin`. Never allow public self-registration as admin.
5. Set the following Edge Function secrets in Supabase (Project Settings / Edge Functions / Secrets):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side only; never commit or expose it)
   - `TURNSTILE_SECRET_KEY`
   - `GOOGLE_APPS_SCRIPT_URL` (deployed Apps Script web app URL)
   - `DIAGRENT_MAIL_SECRET` (same secret stored in Apps Script Script Properties)
   - `ADMIN_NOTIFICATION_EMAIL` (normally `diagrent@gmail.com`)
   - `SITE_ORIGIN` (the exact public GitHub Pages origin)
6. Configure a Cloudflare Turnstile widget and deploy the Google Apps Script mailer as a web app running as the owner. Restrict its use with the shared `DIAGRENT_MAIL_SECRET`. Do not publish forms until these are configured.
7. Deploy functions using the Supabase CLI from the repository root:
   ```sh
   supabase functions deploy rental-inquiry
   supabase functions deploy service-inquiry
   supabase functions deploy confirm-rental
   ```
8. Test the functions with valid and invalid CAPTCHA tokens, verify that public submissions cannot read private attachments, and verify email delivery.

## Edge Functions included in this branch
- `rental-inquiry`: validates a rental inquiry, verifies Turnstile, calculates started 24-hour rental days from server-side product prices, stores the inquiry and emails the administrator.
- `service-inquiry`: validates a service inquiry, verifies Turnstile, uploads up to five JPG/PNG/WEBP/PDF attachments (8 MB each) to private storage, stores the inquiry and emails the administrator.
- `confirm-rental`: verifies the caller's Supabase access token and admin profile before changing rental status; sends the customer confirmation email only when status becomes `confirmed`.

These functions are an initial backend layer, not a complete production release. The public website still needs its forms wired to the function endpoints, and the admin UI/calendar and end-to-end tests remain outstanding.

## Business rules
- A rental inquiry is not a reservation and does not block a date.
- Every started 24-hour period counts as one full rental day.
- Rental confirmation is sent only after an administrator checks availability and changes the inquiry status to confirmed.
- Equipment handover and return are in person in Grodzisk Wielkopolski. Exact pickup address is disclosed only after confirmation.
- Thermal imaging service inquiries are reviewed manually; price is individually quoted.

## Safety
Never put Supabase service-role keys, Google Apps Script shared secrets or other secrets in frontend files or public GitHub. Use server-side Edge Function secrets only.


## Automatic Edge Function deployment
The workflow `.github/workflows/deploy-supabase-functions.yml` deploys the three functions to Supabase whenever relevant files are merged/pushed to `main`, or when manually started from GitHub Actions. Before enabling it, add these **GitHub Actions repository secrets** under Settings → Secrets and variables → Actions:
- `SUPABASE_ACCESS_TOKEN`: a Supabase personal access token.
- `SUPABASE_PROJECT_ID`: the project reference ID (not the project display name).

Do not put either value in source files or send them in chat. Function runtime secrets (`TURNSTILE_SECRET_KEY`, `GOOGLE_APPS_SCRIPT_URL`, `DIAGRENT_MAIL_SECRET`, `ADMIN_NOTIFICATION_EMAIL`, and the Supabase server keys) must be configured separately in Supabase Edge Function Secrets.
