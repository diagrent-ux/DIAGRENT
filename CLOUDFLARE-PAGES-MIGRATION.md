# DIAGRENT — safe migration to Cloudflare Pages

This repository is a static, multi-page HTML site. The Supabase database, Storage,
Edge Functions, scheduled jobs and Resend email delivery are separate services and
must not be moved or reconfigured as part of the frontend hosting migration.

## 1. Cloudflare Pages project

Create a Pages project and connect the GitHub repository
`diagrent-ux/DIAGRENT`.

Use these settings:

| Setting | Value |
|---|---|
| Project name | `diagrent` |
| Production branch | `main` |
| Root directory | repository root (`/`) |
| Build command | `bash scripts/build-cloudflare-pages.sh` |
| Build output directory | `dist` |
| Environment variables | none required for this static build |

The build script copies only the public website, the `admin/` frontend, public
assets, `robots.txt`, `sitemap.xml`, the favicon and Cloudflare `_headers`
configuration. It deliberately excludes Supabase SQL migrations, Edge Function
source, audit notes, GitHub workflow files, examples and the old GitHub Pages
`CNAME` file.

Do not deploy the repository root directly as the Pages output directory.

## 2. Preview and functional checks

Before attaching the production domain, deploy a preview and test:

- the homepage, catalog, product pages, rental extension page and all legal pages;
- product images, instructions and downloadable documents;
- the admin login, dashboard, calendar, product editing and document workflows;
- product availability and rental pricing loaded from Supabase;
- rental and service inquiry forms, Turnstile verification and confirmation states;
- file uploads, generated documents, email delivery and Resend notifications.

A preview hostname may need to be temporarily added to the allowed hostnames in
Cloudflare Turnstile and to the Supabase Auth redirect URL allow-list. Do not
replace the production Turnstile site key or expose its secret key.

No Supabase project settings, Edge Functions, database migrations, Storage buckets,
cron jobs or Resend credentials should be changed for the frontend deployment.

## 3. DNS preparation — do not skip

The repository currently contains a GitHub Pages `CNAME` file for
`diagrent.pl`. Keep the existing GitHub Pages site and this file until the
Cloudflare deployment is verified and the domain cutover is complete.

Cloudflare Pages requires the apex domain `diagrent.pl` to be added as a zone
on the same Cloudflare account and the zone's nameservers to point to Cloudflare.

Before changing nameservers at the domain registrar:

1. Export or capture the complete current DNS zone from the existing DNS provider.
2. Add `diagrent.pl` as a Cloudflare zone and compare the imported records with
   the source zone one by one.
3. Preserve every mail-related record exactly, including MX, SPF, DKIM, DMARC,
   Resend verification records and any records used by other services.
4. Preserve all other subdomains, TXT verification records and service records.
5. Keep the existing website's current origin records in place during the
   nameserver change. This lets the old site continue serving while Cloudflare's
   zone becomes authoritative.
6. Only after the Cloudflare zone is active, attach `diagrent.pl` under the
   Pages project's **Custom domains** section. Complete the domain-association
   flow there; do not point a DNS record at `*.pages.dev` without associating
   the domain with the Pages project.

Do not guess or recreate DNS records from memory. Missing mail records can break
business email or domain verification even when the website itself works.

## 4. Production cutover and rollback

Keep GitHub Pages enabled during the migration.

After the Pages preview and production `*.pages.dev` deployment pass all checks,
and the imported DNS zone has been verified, attach `diagrent.pl` to the Pages
project and follow the Cloudflare domain activation steps. Verify HTTPS and all
critical site flows again on the production domain.

For rollback, keep the old GitHub Pages deployment, repository `CNAME` file and
a copy of the original DNS zone available. If the new origin does not pass
production checks, restore the previous apex DNS records (or the previous
nameservers, depending on the point of failure) and leave GitHub Pages enabled.

Do not delete the GitHub Pages deployment or remove the repository `CNAME`
until Cloudflare Pages and all business workflows have been verified on
`https://diagrent.pl` for a suitable observation period.
