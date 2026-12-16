# TODO

The short checklist. Features, their data and the book's warnings are in docs/ROADMAP.md; feature numbers
(#) are the book's ranked list. Rule: a change that finishes an item marks it `[x] (YYYY-MM-DD)` in the same
commit, and new work gets an item here before it starts. Updated 2026-12-16.

## Work in progress (helpers' branches; each is ticked here with its date when the coordinator merges it)
- [ ] `revoked-week`: #21 trucking authority revoked or inactive this week, national and state posts (Motus AuthHist `p9yb-q9bt`)
- [ ] `page-weight`: acceptance budget failures (check and company views over budget because of the carrier shard; built assets served without comment lines)
- [x] (2026-12-16) `city-cargo`: #6 city x cargo posts, merged (1,551 posts, tighter bar chosen by the owner)
- [ ] `crash-posts`: #14 crash pages by state and county, #31 crash conditions
- [ ] `insurance-history`: #18 insurance on file and cancellation history (Motus Complete Insur `6w58-hmdi`, InsHist `8smm-x75n`)
- [ ] `driver-lists`: #9 lease-on lists, #22 rookie-friendly (safest companies to start your career)
- [ ] Manual staged data cycle `stage-man-20261216` (`weekly-data.yml -f mode=staged -f parallel=4`, 4 fetch jobs a run): publishes the first data release with Motus authority and CDL schools; then record new post dates (`--record`, `scripts/published.json`)

## Done
- [x] (2026-12-15) Static site, data build scripts, deploy workflow from the newest `data-*` release (f47889c, 6975950, 1600391)
- [x] (2026-12-15) Google tag with consent banner, tracking, privacy section (6975950)
- [x] (2026-12-15) Data releases `data-20261215-49states` and `data-20261215-all56` published (all 56 places)
- [x] (2026-12-15) GitHub Pages source is "GitHub Actions"; dotdecoded.com serves the site
- [x] (2026-12-15) Final rollout round H (RI, VT, DC, GU, VI, AS, MP): national lists and US violations view
- [x] (2026-12-15) Pre-rendered state, list and city posts; sitemap lists only those plus indexable fixed pages (dcc6f3e, 26a0b04)
- [x] (2026-12-15) Clean folder URLs, old `.html` names as noindex redirect stubs, `scripts/routes.mjs` (00c6fd6)
- [x] (2026-12-15) Posts with advice, visible FAQ, Article / FAQPage / ItemList / Dataset schema, honest dates from `scripts/published.json` (00c6fd6)
- [x] (2026-12-15) National home page with stat tiles and the all-states table (00c6fd6)
- [x] (2026-12-15) Financial-terminal redesign: ticker, mono figures, light and dark (00c6fd6)
- [x] (2026-12-16) Colour themes (owner request): default "market" palette (white, violet accent, market green/red, plus a navy dark variant), amber "terminal" kept as the alternative; `data-color` + localStorage `dd-color` set before first paint, footer "Colors" picker, every colour from custom properties, AA contrast measured in all 4 variants (branch `market-theme`)
- [x] (2026-12-16) Cache busting (owner: fixes took hours to show): every `/assets/` URL carries a content-hash stamp, an import map per page maps module imports and `asset()` lookups to stamped URLs, `check-pages.mjs` enforces it (`scripts/stamp.mjs`, CLAUDE.md "Cache busting and version")
- [x] (2026-12-16) Site version watermark in the header nav (build date and commit, red "page / script" tint on a mismatch) and in the footer
- [x] (2026-12-15) One shared footer on every page; Lookup button in the header on phones (f73b288)
- [x] (2026-12-16) Credit (owner request): "Built and managed by ArtivicoLab" (followed link to https://artivicolab.com/) as the last footer line on every page, a "Who runs DOTDecoded" section on /about/ (`#who`), and ArtivicoLab as `creator` and `maintainer` of the home page WebSite JSON-LD (branch `credit`)
- [x] (2026-12-16) Source lines say just "FMCSA data" with the date (owner): one helper `assets/js/source.js` (`SOURCE`, `sourceText`) for posts, footer, lists, views and learn pages; dataset names and links only on /about/ and in JSON-LD
- [x] (2026-12-15) `check-pages.mjs` in the deploy (titles, canonicals, schema, FAQ, dashes, links, sitemap)
- [x] (2026-12-15) Acceptance budgets +2 KB for the footer (d2727d0)
- [x] (2026-12-15) Tag Manager container sends page views to GA4 `G-47HTMM9Q9L`
- [x] (2026-12-16) Trucking by category on home and `/states/` (owner: "how many trucks are in hazmat and so on, by categories"; branch `home-categories`): carriers, share, self-reported trucks and drivers with impossible filings left out (3,542 companies; 81 million trucks as filed vs 9.08 million counted), median fleet, vehicle OOS vs all carriers, link to a national or the biggest state list; `states/<ST>-categories.json` from build-data, shard fallback on older releases (`scripts/categories.mjs`). Home 33.7 KB first visit (budget 37)
- [x] (2026-12-16) #14 crash posts and #31 crash conditions (branch `crash-posts`): build-data pulls the Crash File a second time per place by where the crash happened (`state='GA'`, 16 columns, no company or vehicle fields) and writes `data/crashes/<ST>.json` (`scripts/crash-place.mjs`, one count per crash, county names in `scripts/crash-counties.json` from `scripts/build-county-names.mjs`); `scripts/crash-pages.mjs` builds `/us/truck-crashes/`, 50 state posts and 216 county posts (300+ crashes) with month, county, light, surface, weather and time tables, reporting-lag and reporting-gap handling, the fault note under every figure, advice, FAQ, Article / BreadcrumbList / FAQPage / Dataset / ItemList; links from state hubs, home, `/states/`, the footer and `/about/#crashes`. Older releases have no `data/crashes/`: no crash posts, nothing else changes
  - [ ] After the first release with `data/crashes/`: `build-pages.mjs <site> --record` and commit `scripts/published.json` (267 new paths)
  - [ ] Crash follow-ups: maps; county deaths from NHTSA FARS (ROADMAP "Other ideas"); recheck `scripts/crash-counties.json` when FMCSA publishes a new Crash File dictionary (Rev 05, 2025-11-04 now)
- [x] (2026-12-16) #13 CDL school finder (branch `cdl-schools`): `scripts/build-schools.mjs` reads FMCSA's Training Provider Registry download into `data/schools/`; `/us/cdl-schools/`, 49 state posts and 22 city posts (10+ public locations; 7 places and 2,663 small cities cut or folded), sortable tables, advice, FAQ, Article / ItemList / FAQPage schema, links from state and city hubs, home and `/states/`, `/about/#schools`

- [x] (2026-12-16) Small fixes (branch `small-fixes`): partial data builds (VT+GA) no longer crash `build-pages.mjs` in `blog.mjs` (question posts need all 56 places) or fail check-pages on a home link to an unbuilt `/us/safest/`; `tests/tables.mjs` no longer fails CDL school pages on the next table's legitimate floating header and sweeps every table on every page. Full 56-place build byte-identical.
## Merged branches (2026-12-15 and 2026-12-16)
- [x] (2026-12-15) Data site `dotdecoded-data` at `data.dotdecoded.com`: data served cross-origin (ACAO *), main site artifact 127 MB without `data/`.
- [x] (2026-12-15) Driver tools: left drawer with official state size and weight limits (never fleet card figures), G.O.A.L. card, axle-fix helper, Near me (city list preloaded, 10 s timeout). Rankings acceptance budget 47.5 KB.
- [x] (2026-12-15) Docs: CLAUDE.md, docs/ROADMAP.md, this file.
- [x] (2026-12-15) Sortable tables (owner request): every data table sorts by clicking a column header (▲/▼, aria-sort, keyboard), ranks and pinned rows kept, `assets/js/sortable.js` loaded on first click. Tables never hide columns on phones: they scroll in their own box with a sticky first column, a right-edge shade and a sticky header row (`sticky-head.js`). Branch `sortable-tables`.
- [x] (2026-12-16) Sortable tables, owner report "home 'How do all the states compare?' does not sort, header not sticky" (branch `sort-fix`): not reproducible in Chromium on origin/main or live (390 to 2560 px, mouse, touch, wheel, floating copy all sort and stick), but a click in a header cell beside its label did nothing (the label button is about half the cell: 74 of 140 px on home, 67 of 512 px on GA lists). Now a click anywhere in a header cell sorts, on the real header and the floating copy, also for the interactive lists. Guards: `check-pages.mjs` fails a table in a `.table-wrap` without `data-sort`, a header button in every cell, a labelled focusable box, or a page module importing `core.js`; browser test `tests/tables.mjs`. Follow-up if the owner still sees it: ask browser and device (Safari not tested here).
- [x] (2026-12-15) Weekly history summaries (national, 56 places, 2,722 cities) kept in git under `history/` (`scripts/build-history.mjs`), seeded with `history/2026-W51.json` from `data-20261215-all56`; per-carrier snapshot script (`scripts/build-snapshot.mjs`, 10.5 MB gzip) for Releases `snap-<week>`; workflow `weekly-history.yml` (Tuesdays); site shows week-over-week and year-over-year moves with dates (ticker, home and state tiles) once a second week exists, and a state "week to week" table from 4 weeks. Owner approved 2026-12-15.
- [x] (2026-12-15) Weekly history, first run: release `snap-2026-W51` uploaded, `weekly-history.yml` run by hand (run 49719491058, success, no new commit as expected). `main` has no branch protection, so the bot can push.

## Next (code)
- [x] (2026-12-15) Weekly per-carrier snapshots stored outside the repo: `weekly-history.yml` attaches `snapshot-<week>.json.gz` to the Release `snap-<week>` (DOT, trucks, drivers, status, added, rating only). `SNAPSHOT=1` in build-data now writes to the gitignored `snapshots/`.
- [x] (2026-12-16) Weekly data workflow `weekly-data.yml` (first one-shot version; now staged over the weekend, see the staged item below): builds all 56 places, guard (`scripts/check-data-release.mjs` + page build + check-pages) before anything is published, `data-YYYYMMDD-all56` release as Latest, dispatches `weekly-history.yml`, deploys the data site then this site, keeps the newest 4 `data-*` releases. Old `build-data.yml` retired. "Newest release" now sorts by `publishedAt`.
- [ ] First full build on runners: watch time, memory and guard numbers. (2026-12-16: both one-shot dry runs without a token died on throttling; the staged mode replaces it. `DATA_DISPATCH_TOKEN` is set. The manual cycle `stage-man-20261216` is running, see "Work in progress".)
- [ ] dotdecoded-data `deploy.yml`: sort the default "newest data-* release" by `publishedAt`, not `createdAt` (createdAt is the target commit's date; same-commit releases tie). The weekly workflow always passes the tag, so only hand runs without `-f tag=` are affected.
- [ ] Weekly releases add new post paths and cities, but nothing commits `scripts/published.json` (`build-pages.mjs --record`) or `scripts/city-coords.json` (`build-city-coords.mjs`) yet: new posts show the data date as `datePublished` until recorded, new cities are left out of Near me. Decide: a bot commit of those two files in `weekly-data.yml`, or record by hand after each month.
- [x] (2026-12-16) History follow-ups, part 1: city page tiles with week and year moves and a city "week to week" table from 4 weeks; "left and joined the active list" line (from `census`) on home and state hubs. Both appear on their own once a second week (and its snapshot) is saved; checked with a scratch fixture.
- [ ] History follow-ups: Tier 4 posts once enough weeks exist (#36 growth and #37 drops need a few weeks of snapshots, #38 survival needs a year or more).
- [x] (2026-12-16) Blog layer (branch `blog`, `scripts/blog.mjs`, CLAUDE.md "Blog layer"): 7 national question posts under `/blog/<slug>/` (`BlogPosting`), `/blog/` newest first with excerpts (100 a page; older pages noindex), 5 topic hubs (`CollectionPage`), "Related posts" on every post, "Latest posts" on home, `/feed.xml` (RSS 2.0, 50 newest, honest dates), footer link; check-pages and acceptance cover the new kinds. +2.5 MB of site (127.1 to 129.6 MB), +13 indexable pages, +39 noindex index pages.
- [x] (2026-12-16) Blog follow-up: first-publish dates of the 7 question posts recorded in `scripts/published.json` (438d2c4).
- [ ] Blog follow-ups: a CDL schools question post once school data ships in the release, if it says more than `/us/cdl-schools/`; week-over-week question posts once `history/` has a few weeks.
- [x] (2026-12-16) New Year titles: every "(YEAR)" title, h1, description, headline, og:title and sitemap lastmod comes from the data date (`YEAR` in build-pages), and `weekly-data.yml` builds fresh data on January 1 (retry January 2), so posts say "(2027)" from New Year's Day. Checked with a faked 2027-01-01 build: 3,869 pages "(2027)", none "(2026)".
- [x] (2026-12-16) National new-companies post `/us/new-this-week/` (owner 2026-12-16, "show all"): every place ranked by new registrations, top cities, every new company of the week (newest server-side, the rest on demand from the data site), sections for states below the 10-company post minimum; state posts list the whole week (no 50 cap); links from home, /states/, state hubs and state posts. Branch `new-us`.
- [x] (2026-12-16) Towing company lists (owner request, branch `towing`): companies picked by name (towing, wrecker, recovery with a vehicle word, roadside service; `scripts/towing-match.mjs` + test), `/us/towing-companies/`, 52 state posts, 8 city posts (`scripts/towing.mjs`), by-name note on every post, `/about/#towing`, links from hubs, home, `/states/`, blog Fleets
- [ ] Towing posts go live: after deploying, run `build-pages.mjs <site> --record` and commit `scripts/published.json` for the 61 new paths
- [ ] Towing follow-up (owner): 8 city posts at the tighter `CITY_CARGO_MIN` bar; a looser towing-only bar (50 companies, 10 inspected, 100 inspections, 5 rated) would give 24
- [x] (2026-12-16) #21 Authority revoked or inactive this week (branch `revoked-week`): the global part reads FMCSA's Motus Complete AuthHist `p9yb-q9bt` (status changes of the week, one request), each place joins them to its census by USDOT (`states/<ST>-revoked.json`), the assembly writes `states/US-revoked-week*.json`; posts `/us/revoked-this-week/` (every place ranked, FMCSA's reasons, newest 100 companies plus "Show all", small places in sections) and `/state/<st>/revoked-this-week/` (10+ companies), hub line on every state hub, links from home and `/states/`, method on `/about/#revoked`. Reasons in FMCSA's words with filers' emails cut (`cleanReason`). Staged and one-shot output byte-identical (VT, RI, DE, GA); old releases build no post and no link.
  - [ ] Follow-up: about a third of the week's companies are in no active census (2026-12-16: 532 of 1,598 against the release census), so they are counted, not listed. If the owner wants them: one census lookup by USDOT for those numbers in the global part (any status), linked to SAFER instead of a company view (they have none).
  - [ ] Follow-up: watch the first real weekly release with the files (timing of the extra global request, counts, TX post size; 2026-12-16 estimate TX 165 companies, 12.4 KB gz HTML).
- [ ] Analytics events for list pages (city, ranking, state, new)
- [ ] City x cargo posts go live: after deploying, run `build-pages.mjs <site> --record` and commit `scripts/published.json` for the 1,551 new paths (else `datePublished` shows the data date)
- [ ] Lighter city and ranking first view (first 25 rows under 20 KB; parked code "parked-firstview")
- [x] (2026-12-16) `weekly-data.yml` runs `build-schools.mjs` (not fatal) before packing the release.
- [x] (2026-12-16) Data build survives Socrata throttling on runners (dry run 49874850802 died at CA on 429/503): shared `scripts/soda-fetch.mjs` for `build-data.mjs` and `build-violations.mjs` (Retry-After, up to 10 jittered retries, shared pause and adaptive gap, 500 ms between anonymous requests, 30 min budget per request, other 4xx fail fast), tests in `scripts/tests/soda-fetch.test.mjs`; `weekly-data.yml` step limits 180/100 min, job 355 min.
- [x] (2026-12-16) Spread-out weekly data refresh without a Socrata token (owner 2026-12-16, branch `staged-data`): 114 resumable parts (global, `data-<ST>` and `viol-<ST>` per place, schools) fetched a few per hourly run Saturday 00:00 to Tuesday 06:00 UTC, kept in a draft release `stage-<cycle>`, assembled into the same files as a one-shot build and published by the same guard and publish job; deadline report, New Year window (every 20 min, 4 parallel jobs), one-shot mode when `SODA_APP_TOKEN` is set or by hand. `scripts/stage-data.mjs`, `scripts/stage-lib.mjs` (+ tests). CLAUDE.md "Staged weekly data".
- [ ] Staged data, first real cycle: after merging, watch `wk-20261226` (2026-W51 already has a release, so Saturday 2026-12-19 is skipped), or start one by hand with `gh workflow run weekly-data.yml -f mode=staged -f publish=false` (repeat to fetch more parts). Note per-part times and throttling; tune `STAGE_*` in `weekly-data.yml`.
- [ ] If the big places (CA, TX, FL) keep failing as one part: split their build-data pulls into chunks (e.g. inspections by month range) as extra parts.
- [ ] CDL schools go live: after the first weekly-data release with `data/schools`, run `build-pages.mjs <site> --record` and commit `scripts/published.json` for the 72 new paths
- [ ] CDL schools follow-ups: re-check the ELDT facts on the pages yearly; "schools near me" in the Near me pop-up
- [x] (2026-12-16) #16 Broker check `/broker-check/` and explainer `/learn/broker-authority/` (branch `broker-check`): broker authority, bond or trust fund on file vs required, suspension notice, carrier authority on the same USDOT, SAFER and FMCSA licensing record links, warning signs of double brokering; `assets/js/broker.js` (+ `scripts/tests/broker.test.mjs`), acceptance page type `brokerCheck` (budget same as check), footer, tools and learn links.
- [ ] Broker check follow-ups: authority grant date and bond/insurance cancellation history (Motus Complete AuthHist `p9yb-q9bt` and InsHist `8smm-x75n`, by docket; overlaps #18 and #21); a national "active brokers without a bond on file" count (about 949 in Motus, 80 in the legacy-shape release of 2026-12-15) once the build writes one.
- [ ] Prune old backups in `dotdecoded-cache/backups`
- [ ] Not tested yet: Safari, Firefox, real phones, real printers, screen readers
- [ ] Not verified: plain-English violation lines vs rule text; deadline, UCR, IFTA and IRS source text
- [x] (2026-12-16) `violations-page.js` wrote the season labels "Dec to Feb" and "Jun to Aug" with an en dash (U+2013) in visible text: now "to". Same sweep: the "n/a" placeholder replaces the lone en dash for missing figures (`core.js` `int`/`pct`/`compact`/`date`, company view, check, compare, lookup), date ranges in `new.js`/`lists.js`/deadlines, fleet-size band labels (`build-data.mjs`, and `state.js` cleans old data), glossary "0-9"

## Features still to build (see ROADMAP for status and warnings)
- Tier 1: [x] (2026-12-16) #13 CDL school finder · [ ] #9 Lease-on lists · [x] (2026-12-16) #6 city x cargo posts (branch `city-cargo`: 1,551 posts above `CITY_CARGO_MIN`, `scripts/city-cargo.mjs`)
- Tier 2: [x] (2026-12-16) #14 crash pages by state and county · [ ] #15 mover pages · [x] (2026-12-16) #16 broker check · [ ] #17 self-check tips · [ ] #18 insurance history · [x] (2026-12-16) #21 revoked this week · [ ] #22 rookie-friendly · [ ] #24 Spanish
- Tier 3: [ ] #25 best and worst states post · [ ] #26 toughest inspection states · [ ] #29 monthly state report · [ ] #30 hotspot map · [x] (2026-12-16) #31 crash conditions · [ ] #32 blitz calendar · [ ] #33 fleet age · [ ] #34 ELD checker · [ ] #35 cross-border
- Tier 4 (history saved weekly since 2026-W51; needs weeks to months of it): [ ] #36 growth · [ ] #37 drops · [ ] #38 survival · [ ] #39 chameleon (needs addresses, not in the snapshot) · [ ] #40 DOT physical finder

## Owner decisions
- [ ] **Hosting before any money**: GitHub Pages terms do not allow running an online business; the book recommends Cloudflare Pages before ads, job listings, featured spots or lawyer ads.
- [ ] Single-company pages: stay on hold (current rule) or reopen for big fleets
- [ ] Badge rule (10+ trucks, 20+ driver and vehicle inspections, both OOS rates at or below national, no OOS order, not Unsatisfactory)
- [x] (2026-12-16) CDL schools: one-person schools are shown under the name FMCSA publishes, a person's name included (owner decision); "X DBA Y" still keeps only Y.
- [ ] Sole proprietors' legal names on company views are personal names: keep as FMCSA publishes them?
- [x] (2026-12-16) CDL schools: link a school's own website only when the registry file lists one (owner decision 2026-12-16); no link otherwise, never a guessed or searched site (branch `school-websites`: `webUrl()` in `build-schools.mjs`, `rel="nofollow ugc"` links on the school posts).
- [ ] Google tag weight (186 KB gz first visit) vs a lighter option
- [ ] Company view about 70 to 73 KB vs its budget (67 KB, 72 on data layout 2; check and broker check 57.5 on layout 2 and over it on the 2026-12-15 release): smaller carrier files (15 KB cap, about 2,400 more files) or accept (branch `page-weight` is working on it)
- [ ] Search range files 35 KB vs 16 KB (about 2,000 more files, lighter typing)
- [x] (2026-12-16) Authority data: legacy `6eyk-hxee` (frozen 2026-05-14) dropped; authority and insurance now from Motus: official `inys-ebih` first, `b7hi-urve` (Motus Complete) for the rest, pending suspension notices from `nnvr-vhtn` (`scripts/authority.mjs`, CLAUDE.md "Operating authority (Motus)").
  - [ ] Follow-up: companies whose Motus business state differs from their census state are missed (GA 47 legacy-active carriers); look them up by USDOT for for-hire carriers with no entry, if the request count allows.
  - [ ] Follow-up: when FMCSA's official Motus Carrier file (`inys-ebih`) covers the whole registry, drop `b7hi-urve` (validation copy). Recheck its USDOT count monthly (2026-12-16: 216,459 vs 1,388,820).
  - [ ] Follow-up: deploy order for this change: merge just before a weekly data run, or deploy the main site after the first Motus release, so the fixed pages' new Motus wording and the data agree.

## Owner tasks (accounts and settings)
- [ ] Search Console: add dotdecoded.com and submit `https://dotdecoded.com/sitemap.xml` (there is no index.xml)
- [x] (2026-12-15) DNS: `data.dotdecoded.com` answers (serves `meta.json`)
- [x] (2026-12-16) Secret `DATA_DISPATCH_TOKEN` set (fine-grained, org `dotdecoded`, only `dotdecoded-data`, Contents read and write; verified push access). It expires: see CLAUDE.md "Secrets".
- [ ] Free Socrata app token as `SODA_APP_TOKEN` (strongly recommended: anonymous runs from GitHub runners get throttled hard; the build survives but is much slower)
- [x] (2026-12-16) Tag Manager: GA4 Event tag for the custom events (`dd_.*|company_.*|search.*|suggestion_select|check_result|compare_.*|tool_calculate|lookup_.*|chart_table_open|badge_snippet_copy|saved_.*`), publish
- [x] (2026-12-16) GA4: filter to hostname dotdecoded.com (drops localhost test hits)
- [x] (2026-12-16) GA4 "tag detected" check
