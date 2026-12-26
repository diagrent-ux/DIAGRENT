#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT_DIR="$ROOT_DIR/dist"

# Publish only the public website. Keep Supabase source, migrations, audit files,
# examples and GitHub workflow files out of the web root.
PUBLIC_PAGES=(
  "index.html"
  "katalog.html"
  "produkt.html"
  "przedluzenie.html"
  "uslugi.html"
  "zasady-wynajmu.html"
  "faq.html"
  "kontakt.html"
  "o-nas.html"
  "polityka-cookies.html"
  "polityka-prywatnosci.html"
  "regulamin-wynajmu.html"
)
PUBLIC_SUPPORT_FILES=(
  "favicon.svg"
  "robots.txt"
  "sitemap.xml"
  "_headers"
)

for path in "${PUBLIC_PAGES[@]}" "${PUBLIC_SUPPORT_FILES[@]}" "admin/index.html" "assets/js/supabase-config.js"; do
  if [[ ! -f "$ROOT_DIR/$path" ]]; then
    echo "Required public file is missing: $path" >&2
    exit 1
  fi
done

rm -rf -- "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR/assets" "$OUTPUT_DIR/admin"

for path in "${PUBLIC_PAGES[@]}" "${PUBLIC_SUPPORT_FILES[@]}"; do
  cp -- "$ROOT_DIR/$path" "$OUTPUT_DIR/$path"
done

cp -R -- "$ROOT_DIR/assets/." "$OUTPUT_DIR/assets/"
cp -R -- "$ROOT_DIR/admin/." "$OUTPUT_DIR/admin/"

# CNAME is intentionally not copied: Cloudflare Pages custom domains are
# configured in the Cloudflare dashboard, while the repository copy is kept
# so the existing GitHub Pages deployment can remain available for rollback.

echo "Cloudflare Pages artifact created at: $OUTPUT_DIR"
echo "Public pages: ${#PUBLIC_PAGES[@]}"
echo "Public support files: ${#PUBLIC_SUPPORT_FILES[@]}"
