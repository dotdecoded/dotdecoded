# DOTDecoded

Plain-English pages built from free FMCSA public data, for **truck drivers choosing a company**.
"The visual side of FMCSA, built for drivers." Live at https://dotdecoded.com (GitHub Pages, repo dotdecoded/dotdecoded).
The full plan is the PDF "Trucking Site Complete Book v4" (in the owner's Downloads); TODO.md tracks what is left.

## Rules that are never broken
- Never publish phone numbers, emails, owners' names, street addresses, plates or VINs. Build scrub drops names/DBAs with no letters, SSN/EIN/card/VIN shapes, and any 9+ digit run; drops a name left with fewer than 3 letters.
- Crash reports don't show fault: say so under every crash number.
- Only compare rates after 5+ inspections; only rank after minimums (e.g. 20 inspections and 1 million miles / 10 power units).
- Lead with "best" lists, not "worst" lists. Show the formula on the method page (about.html).
- Don't republish the safety scores Congress had FMCSA hide in 2015 (SMS/CSA percentiles); use raw facts.
- Date and source under every chart. Every company page links to its live SAFER record.
- Facts, not verdicts: never "safe to use"; the job-offer checker says "matches an active company", never "this offer is safe"; say "not enough data" instead of guessing.
- Don't scrape SAFER. Don't use FMCSA emails for outreach.
- Never put an API token in code or a file in the repo — GitHub secrets only (SODA_APP_TOKEN).
- **Never commit generated data** (`data/`, `history/`). Data ships as a GitHub Release file (see Deploy).
- Keep pages light for drivers' phone data: data files are capped (company/MC files 20 KB gz, others 35 KB gz); measure page weight before adding anything heavy.
- Tracking: the owner wants everything tracked. Page text must say truthfully what analytics records (tool pages say which results are recorded). Only email addresses are masked in tracked text.

## How it is built
- Static site, no framework, no bundler. HTML shells at the root; ES modules in `assets/js/`; one stylesheet `assets/css/site.css` (+ small per-area CSS files).
- Query-string routing: `carrier.html?dot=`, `state.html?st=`, `city.html?st=&city=&cargo=`, `ranking.html?st=&r=` (incl. `st=US`), `compare.html?a=&b=`, `check.html?dot=|q=`, `violations.html?st=`, `new.html?st=`, `search.html?q=`.
- `assets/js/core.js`: shared layout (header, footer, ticker), `getMeta`, `getCarrier`, `dotFromMC`, `searchNames`, `track()` analytics helper. Keep it small; page-only code lives in its own module and is loaded lazily where possible (`lookup.js`, `autocomplete.js`, `datalayout.js`, `safety.js`, `carrier-table.js`, `consent.js`).
- `assets/js/datalayout.js` is the single source of data file paths (layout v2: positional carrier records, schema in data; search range files + `index.json`, `top-s.json`).
- Theme: light "paper terminal" default, dark optional; `data-theme` on `<html>`, localStorage `dd-theme`. Every page has the same head snippet (Google tag + consent defaults, color-scheme metas, inline theme script before the stylesheet).
- Analytics: Google Tag Manager `GTM-K33VF7V5` → GA4. Consent Mode v2 (denied by default in EEA/UK/CH, granted elsewhere), banner in `consent.js`, choice in localStorage `dd-consent`. Events pushed with `track()` (`dd_page`, `dd_click`, `dd_outbound`, `dd_form`, `company_*`, `search`, `check_result`, `tool_calculate`, …).

## Data
- Sources: data.transportation.gov (Socrata): census `az4n-8mr2`, inspections `fx4q-ay7w`, crashes `aayw-vxb3`, licensing `6eyk-hxee`, OOS orders `p2mt-9ige`, Motus `b7hi-urve`, violations `876r-jsdb`. 24-month window.
- `scripts/build-data.mjs` (env: `STATES`, `DATA_LAYOUT=2`, `CACHE_DIR`, `BUILD_OUT_DIR`, caps) and `scripts/build-violations.mjs` (env: `STATES`, `VIOL_PARTS_DIR`, `NATIONAL_STATES=all`, `RESUME=1`; run with `node --max-old-space-size=256`).
- Raw downloads and backups live OUTSIDE the site folder in `/Users/gradikayamba/dotdecoded-cache/` (viol-parts, backups) — never deploy it.
- Coverage: 56 places (50 states, DC, PR, GU, VI, AS, MP). National lists and the US violations view switch on only when all 56 are built.

## Local preview and tests
- `python3 -m http.server 8080 --bind 127.0.0.1` from the project root → http://127.0.0.1:8080
- Acceptance suite: `PLAYWRIGHT_PATH=<playwright> node tests/acceptance.mjs --base http://127.0.0.1:8080 [--states GA,TX] [--only company,typing]` — page weight budgets, data file caps, privacy scan of the data, typing test.
- Data layout tests: `node scripts/tests/datalayout.test.mjs`.
- In every browser test, block `googletagmanager.com` and `google-analytics.com` and set localStorage `dd-consent` so tests never count as visits.

## Deploy
- `.github/workflows/deploy.yml` (GitHub Pages, source = GitHub Actions): copies the HTML + `assets/`, downloads `data.tar.gz` from the newest release tagged `data-*`, builds sitemaps, publishes. Runs on push to main or by hand (`gh workflow run deploy.yml`) — run it by hand after publishing a data release.
- New data: build locally (or in CI later), `tar -czf data.tar.gz data`, publish a release `data-YYYYMMDD-…` with that file.
- GitHub Pages limits: 1 GB site, ~100 GB/month bandwidth. National data is ~780 MB / ~12,700 files.

## Working conventions
- Commit or push only when the owner asks. Don't commit `data/`, `history/`, screenshots, or the old `build-data.yml` workflow (it commits data; to be replaced).
- Verify before reporting: load the real pages in a browser, both themes, 390 px and 1200 px, no page errors, no sideways scroll.
