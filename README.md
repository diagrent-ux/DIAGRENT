# DIAGRENT

Public website for DIAGRENT, hosted on GitHub Pages.

## Current state
- Public landing page rebuilt with responsive navigation and the agreed navy / white / yellow visual identity.
- Correct public contact details: diagrent@gmail.com, 536 277 162, Grodzisk Wielkopolski.
- Sections: home, equipment categories, thermal imaging service, rental rules, about, FAQ and contact.
- No fake products, invented prices or fabricated availability are displayed.
- Rental/service request back end, administrator panel, calendar and automatic emails are not activated yet. They require a Supabase project and secure server-side configuration.

## Publish
Merge the reviewed changes into `main`. GitHub Pages should deploy the main branch from the repository root.

## Backend setup (next implementation stage)
1. Create a Supabase project on the free tier.
2. Run `supabase/schema.sql` in Supabase SQL Editor.
3. Create a private Storage bucket named `service-attachments`.
4. Create the first admin user in Supabase Auth, then insert that user's UUID into `public.profiles` with role `admin` using SQL Editor. Never allow public self-registration as admin.
5. Configure server-side Edge Function secrets for the Supabase service role, CAPTCHA verification and email provider. Secrets must never be committed to this repository.
6. Deploy Edge Functions for rental and service inquiry intake, admin status changes and email notifications.
7. Configure Cloudflare Turnstile and test spam protection, RLS, private attachment access and email delivery before enabling public forms.

## Business rules
- A rental inquiry is not a reservation and does not block a date.
- Every started 24-hour period counts as one full rental day.
- Rental confirmation is sent only after an administrator checks availability and changes the inquiry status to confirmed.
- Equipment handover and return are in person in Grodzisk Wielkopolski. Exact pickup address is disclosed only after confirmation.
- Thermal imaging service inquiries are reviewed manually; price is individually quoted.

## Safety
Never put Supabase service-role keys, Resend API keys or other secrets in frontend files or public GitHub. Use server-side Edge Function secrets only.
