# DOTDecoded roadmap

The owner's master plan is "Trucking Site: The Complete Book v4" (December 14, 2026, 41 pages: site plan,
every feature ranked in tiers, ideas parts 1 to 14, how it is built, Cloudflare Pages guide, FMCSA data keys
cheat sheet, FMCSA data catalog, competitor study). This file is that book distilled and checked against the
code. It is a living file: when a change finishes or starts an item, update its status here in the same
commit (see CLAUDE.md, "Way of working"). TODO.md is the short checklist of what to do next.

Status was verified against the code on 2026-12-15 (branch `main` at d2727d0); rows touched by the 2026-12-16
merges (#13, #16, #18, #20, #21, the blog layer, driver tools, weekly data) were updated on `main` at 438d2c4.
Branches being built right now are listed in TODO.md, "Work in progress".

- **done**: shipped on main and working.
- **partly**: some of it is shipped; the "Status" column says what is missing.
- **not started**: nothing in the code yet.
- **on hold**: the owner has decided against it for now (see "Decisions since the book").

Where the book and a later owner decision disagree, the decision wins. Read "Decisions since the book" first.

## Decisions since the book (owner, 2026-12-15)

| # | Decision | What it overrides in the book |
|---|---|---|
| a | **Audience is everybody**: families, researchers, journalists, shippers and brokers, then drivers. Write for the general reader first. | The book's "built for drivers" angle. Driver tools stay, but drivers are a sub-case, not the default reader. |
| b | **The site is a data blog of state, city and list posts.** No single-company pages in the sitemap and no new single-company pages. Company views (`/carrier/?dot=`) stay as noindex, nofollow lookups. Confirmed by the owner 2026-12-16: single-company pages stay off; company info opens in a pop-up from every company link (`#dot=N`, not indexable). | The book's "real company pages for 50+ truck fleets" (How it is built) and indexed "Swift vs Werner" comparison pages are **on hold** unless the owner reopens them. |
| c | **Look: Bloomberg terminal / Wall Street data desk** (amber on near-black, ticker band, mono figures, dense tables). | The book's plainer look; "night mode with big text" is folded into the terminal theme. |
| d | **Data moves to a separate Pages site, `dotdecoded-data`, served at `data.dotdecoded.com`** (in progress on branch `external-data`). The main site keeps only pages; browsers fetch JSON from `DATA_BASE`. | The book keeps data and pages in one site. This also frees most of the 1 GB GitHub Pages limit. |
| e | **Driver tools** (**done** 2026-12-15, merged from branch `driver-tools`): a left drawer with official state size and weight limits (never the fleet card figures), a G.O.A.L. (Get Out And Look) card, an axle-fix helper, and "Near me" (closest city page, computed in the browser from Census Gazetteer coordinates). | Adds tools the book does not list; extends the axle weight calculator (part 12). |
| f | **Hosting: still GitHub Pages.** | The book says GitHub Pages terms do not allow running an online business there and recommends Cloudflare Pages once ads or money start. **Open owner decision: must be settled before adding ads, paid listings, featured spots or any income.** |
| g | **Tables**: every data table sorts by clicking its column headers; on small screens tables never hide columns, they scroll sideways in their own box with the first column and the header row kept in view (2026-12-15, **done**, branch `sortable-tables`). | The book's phone tables that drop secondary columns. |
| h | **Colour themes (2026-12-16)**: the default palette is "market", a finance-portal look (white, deep violet accent, market green and red), with a dark variant; the amber terminal palette stays as the alternative, picked in the footer. Colours only: no other site's name, logo or fonts. | Decision c: the look stays a data desk (ticker, mono figures, dense tables); amber is no longer the default. |
| i | **Page chrome (2026-12-16, done)**: driver tools open from a tab on the left edge, lookup and checks from one on the right (tap or swipe from the edge), the ticker band is a bar of moving figures pinned to the bottom of the screen, with go to top and go to bottom buttons. No bottom tool dock, no floating lookup button (CLAUDE.md "Page chrome"). | Row e's bottom dock and the top ticker band position. |
| j | **One national rate and place minimums (2026-12-17, done)**: every national figure and comparison uses `meta.national` (no second "all carriers" rate summed from states or categories); a state, territory, city or category shows a rate only with 100 vehicle (or driver) inspections, else "not enough data"; "states" rankings hold the 50 states and DC, territories are listed but not ranked (CLAUDE.md, `assets/js/place-rate.js`). | The book's single 5-inspection minimum, which let American Samoa (10 inspections) show 50.0% and Guam lead the safest states. |
| k | **The bottom bar speaks plain English (2026-12-18, done)**: no bare codes or figures; every item says what it counts, for where and when, with a varied mix of facts (state facts first on state and city pages), bigger text (CLAUDE.md "Page chrome", "What the bar says"). | Decision c's ticker of codes ("GA 24.8% ▲+1.8"). |

## Open owner decisions

1. **Hosting before money** (decision f): move to Cloudflare Pages (free: 20,000 files, 25 MB a file, unlimited bandwidth, business use allowed) or another host before any ad, job listing, featured CDL school spot or lawyer ad goes live. The book's setup guide: Direct Upload project, API token with "Cloudflare Pages: Edit", secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, deploy with `cloudflare/wrangler-action`. Note the 20,000-file cap per site on the free plan: on 2026-12-15 the data is about 13,000 files and the posts about 3,900, so each site fits on its own, but count again before moving (the build's `MAX_FILES` is 18,000).
2. **Single-company pages** (decision b): **decided** 2026-12-16, they stay off; company info shows in a pop-up (CLAUDE.md "Company pop-up and safety badge").
3. From TODO.md: badge rule and sole proprietors' legal names, **decided** 2026-12-16 (badge: 10+ trucks, 20+ driver and 20+ vehicle inspections, both OOS rates at or below national, no OOS order, not Unsatisfactory; names as FMCSA publishes them). (Google tag weight: **done** 2026-12-16, owner chose the light version: first-party GA4 sender `assets/js/ga.js`, no Google script; CLAUDE.md "Analytics".) (Company page budget and search file size: settled 2026-12-16 without an owner decision, branch `page-weight`; see CLAUDE.md "Page weight".)
4. **Authority datasets**: **done 2026-12-16** (owner approved the switch the same day). The legacy `6eyk-hxee` was frozen on 2026-05-14 and is no longer used. Authority and insurance come from Motus: the official Motus Carrier `inys-ebih` where it has a row, the Motus Complete Carrier `b7hi-urve` for the rest (the official file covers only about 16% of USDOT numbers so far; where both list one they agree 99.7%), pending suspension notices from Motus Complete RevokeSuspend `nnvr-vhtn`. The official Insur/InsHist/AuthHist/RevokeSuspend files (`c5y8-a4uz`, `3uet-3z4i`, `yu5v-wbh6`, `wb4f-neki`) hold only the Motus-era subset; their "Complete" twins (`6w58-hmdi`, `8smm-x75n`, `p9yb-q9bt`, `nnvr-vhtn`) hold the full history. Details: CLAUDE.md "Operating authority (Motus)".

## Recommended next steps (the book's "start now" items not done yet)

1. **Weekly history snapshots**: **done 2026-12-15** (owner approved). The book: "history can't be rebuilt later; FMCSA only shows today's numbers. Every week you wait is a week of history lost." Weekly aggregates in git (`history/<YYYY>-W<NN>.json`, `scripts/build-history.mjs`, seeded 2026-W51), per-carrier snapshots (DOT, trucks, drivers, status, add date, rating; gzip, about 10.5 MB) on Releases `snap-<week>` (`scripts/build-snapshot.mjs`), workflow `weekly-history.yml`; pages show moves since an earlier saved week (ticker, home, state and city tiles, week to week tables from 4 weeks) and how many companies left and joined the active list (home and state hubs, from 2026-12-16). Details in CLAUDE.md "Weekly history". It reads the newest `data-*` release, which step 2 publishes every weekend. Feeds every Tier 4 feature.
2. **Weekly data workflow**: **done 2026-12-16**. `weekly-data.yml` (weekends and January 1; staged parts without a token since 2026-12-16) rebuilds data in Actions, checks it against the previous release, publishes a `data-*` release, saves the week's history, deploys the data site, then the main site. Replaced the old `build-data.yml` that committed data. Details in CLAUDE.md "Build pipeline and deploy".
3. **Free Socrata app token** as the GitHub secret `SODA_APP_TOKEN` before scheduled pulls.
4. **January year list**: "Safest trucking fleets in <state> 2027" posts, published in January (launch tip, part 7).
5. **Settle hosting** (decision f) before any income.

## Tier 1: build first (the core)

| # | Feature | What | Data | Status | Book's warnings |
|---|---|---|---|---|---|
| 1 | Company pages | Plain-English summary, OOS rates vs national, inspections by month chart, "what inspectors find", safety rating, age badge, OOS-order banner, authority and insurance, HOS score, driver-to-truck ratio, safety trend, miles per truck, SAFER link | `az4n-8mr2`, `fx4q-ay7w`, `aayw-vxb3`, `876r-jsdb`, `p2mt-9ige`, Motus `inys-ebih`, `b7hi-urve`, `nnvr-vhtn` | **done** as the noindex lookup view `/carrier/?dot=` (`assets/js/carrier.js`), with save, print, compare and badge. Indexed real pages: **on hold** (decision b) | Link to live SAFER record; crash numbers say fault is not shown; "not enough data" under minimums; no personal data |
| 2 | Name search + autocomplete (with DBA) | Type "Wer..." and get Werner with DOT and city | Census `legal_name`, `dba_name` | **done** (`autocomplete.js`, `search.js`, `data/search/` prefix files) | Keep search files small for phones |
| 3 | Sticky DOT lookup pop-up | Type a DOT or MC number, see a summary in a dialog | Same as company view | **done** (`lookup.js`): `Lookup` button in the header on phones, floating button on wide screens only (owner: nothing floats over text on a phone). 2026-12-18 (branch `popup-batch1`, ideas PDF 37, 38, 31): USDOT and MC copy buttons, authority age line (grant and, from the next release, reinstatement dates from Motus AuthHist), last roadside inspection, and one MC not-found wording in every lookup box; shared with the company pop-up (`companyCard`) | Fetch only safe columns; DOT not covered links to SAFER |
| 4 | City pages | Every company in a city, largest first, safety numbers beside each | Census, inspections, crashes | **done**: city hubs `/city/<st>/<city>/` and `/safest/` posts for cities over `CITY_PAGE_MIN` | Thin cities are skipped, never padded |
| 5 | Rankings: safest fleets | Safest by size group and place, most improved | Census, inspections, crashes | **done**: state, city and `/us/` lists (safest, 10-49, 50-199, 200+, most improved, biggest, miles per truck) | Minimums (10 trucks, 20 driver and 20 vehicle inspections); lead with best lists; formula on `/about/` |
| 6 | Cargo type pages | Reefer, flatbed, tanker, livestock... per state and city | Census `crgo_*` boxes | **done** (2026-12-16): 19 cargo lists per state as posts; 1,551 city x cargo posts `/city/<st>/<city>/cargo-<cargo>/` above `CITY_CARGO_MIN` (`scripts/city-cargo.mjs`) | Carriers tick the boxes themselves: "says it hauls" |
| 7 | Hazmat companies | Hazmat carriers by state, safety numbers | Census `hm_ind`, inspections | **done**: `hazmat-safest` and `cargo-hazmat` lists | City only, never addresses |
| 8 | Stays-in-state (home time) | Intrastate carriers | Census `carrier_operation` | **done**: `intrastate` and `intrastate-safest` lists | Say "stays in Georgia", not "home every night" |
| 9 | Lease-on companies | Fleets running many leased trucks | Census owned / term-leased / trip-leased counts (`owntruck`, `owntract`, `trmtruck`, `trmtract`, `trptruck`, `trptract` in `az4n-8mr2`; not pulled) | **declined 2026-12-16** (branch `driver-lists`): the fields exist and add up to power units for most fleets (GA 50+ trucks: 511 of 687 exactly), but "term-leased" mixes owner-operators leased on with trucks rented from leasing companies, and the census cannot tell them apart. A tested list (for-hire only, half or more term-leased, split adds up, 1 driver per 2 trucks, 5+ inspections) was topped by UNFI and CVS Health in RI and SiteOne, National DCP in GA, while known lease-on carriers fall out (Landstar's carriers report 0 power units, Bennett Motor Express is also flagged private). Revisit only with a source that names owner-operator programs | Say "may lease on owner-operators"; a count is a hint, not proof of hiring |
| 10 | Company A vs Company B | Two companies side by side | All of the above | **done** as the noindex tool `/compare/`. Indexed "X vs Y" pages: **on hold** (decision b) | Same as company pages |
| 11 | Job scam checker | Is the company in a job offer active? | Census name, DBA, city, status | **done**: `/check/` | Say "matches an active company", never "this offer is safe"; tell drivers to call a number they find themselves |
| 12 | Explainer pages (incl. safety ratings explained) | What is a DOT number, MC number, OOS, safety rating... | Written once | **done**: 9 `/learn/` pages and `/glossary/` | "Not rated" is not a bad mark |
| 13 | CDL school finder | Registered schools by state and city | Training Provider Registry (tpr.fmcsa.dot.gov, public Excel download of all locations, refreshed often) | **done** (2026-12-16, branch `cdl-schools`): `scripts/build-schools.mjs` -> `data/schools/`; posts `/us/cdl-schools/`, 49 state and 22 city posts (10+ public locations each); goes live with the first data release that includes `data/schools/`. Featured spots: not started. "CDL schools near you" in the Near me pop-up (2026-12-16, branch `view-features`): the 5 nearest public in-person locations by city center, `scripts/school-coords.json` + `assets/driver/schools-near.json` | Featured spots are income: settle hosting first (decision f). A listing is self-certified, not a rating |

Tier 1: 11 done, 1 partly, 1 declined (#9, the data cannot support it).

## Tier 2: money and audience

| # | Feature | What | Data | Status | Book's warnings |
|---|---|---|---|---|---|
| 14 | Crash pages by state and county (Georgia crash map) | Crashes by state and county, maps, trends | `aayw-vxb3` | **done** (2026-12-16, branch `crash-posts`) as posts: `/us/truck-crashes/`, `/state/<st>/truck-crashes/` (50 with 2026-12-15 data) and county posts `/state/<st>/truck-crashes/<county>/` (216, counties with 300+ crashes), from a second Crash File pull by where the crash happened (`state`, county code, light, surface, weather, time), counted once per crash; `scripts/crash-place.mjs`, `scripts/crash-pages.mjs`. Not done: maps, county deaths from FARS (row below) | Never name a company as a cause; "crash reports don't show fault" under every number; no "hire a lawyer" copy |
| 15 | Moving companies ("is this mover legit?") | Authority, age, insurance, inspections, OOS orders | Census household goods, Motus | **partly**: `cargo-movers` lists and the company view; no mover-specific post or explainer | Check whether complaint counts can be downloaded before promising them |
| 16 | Broker check | Authority age, bond and insurance, revocations | Motus Carrier, Insur, AuthHist, RevokeSuspend | **done** (2026-12-16, branch `broker-check`): `/broker-check/` (MC, USDOT or name): broker authority status per docket, BMC-84/85 bond or trust fund required vs on file, pending suspension notice (Motus releases) or revocation pending (legacy), carrier authority on the same USDOT with liability on file, USDOT registration date, OOS order, links to SAFER and the FMCSA licensing record (`motus.dot.gov/customer/<dot>/account`, the link SAFER gives); warning signs of double brokering and fake brokers; explainer `/learn/broker-authority/` (Article, BreadcrumbList, FAQPage). Since 2026-12-16 (branch `view-features`): broker authority grant date per docket (first "Granted" row in Motus AuthHist `p9yb-q9bt`, `fetchGrants`, carried in `data/insurance/`) and the bond and insurance history card (`insurance.js`, loaded on scroll); both need a release built with that code | State facts with dates |
| 17 | Owner-operator self-check + printable report | Your record as brokers see it, one-page print | Census, inspections, crashes, insurance | **partly**: company view has a Print button and a print header with date and SAFER link; no "what to fix" tips | Site name on every copy |
| 18 | Insurance on file | Active insurance, cancellation dates | Motus Complete Insur `6w58-hmdi` (489,214 rows) and InsHist `8smm-x75n` (7.8 million rows: cancelled, replaced, name change), by USDOT or docket, no state column; the official twins `c5y8-a4uz`, `3uet-3z4i` hold only the Motus-era subset | **done** (2026-12-16, branch `insurance-history`): "Insurance filings" card on the company view (`#insurance`) and a short one on the job-offer check, loaded on scroll from `data/insurance/` (`scripts/insurance.mjs`, `assets/js/datalayout-insurance.js`, `assets/js/insurance.js`): every filing on file (type, insurer as published, coverage, effective date), ended filings of the last 24 months with dates (5 per docket, the rest counted), and "N insurance cancellations in the last 24 months". Also the earlier required vs on-file liability, below-minimum alert and pending suspension notices. Since 2026-12-16 (branch `view-features`): a short form in the quick lookup pop-up, an "Insurance filings" card on compare (counts side by side), the full card on the broker check, and authority grant dates per docket on the company view card and broker check | Show the data date and link to the live FMCSA record; the files do not say who ended a filing or why |
| 19 | Free safety badge | Image + snippet companies put on their site | None | **done** (`carrier-badge.js`); rule decided by the owner 2026-12-16 (`badge-rule.js`), also a check mark in list tables, the pop-up and the job-offer check | Offer only to fleets with good numbers |
| 20 | New companies this week | Registrations in the last 7 days per state | Census add date | **done**: `/state/<st>/new-this-week/` (every registration of the week), `/new/`, and since 2026-12-16 the national `/us/new-this-week/` (all 56 places ranked, every company reachable) | No verdicts on new companies |
| 21 | Authority revoked this week | Revoked or suspended authorities per state | Motus Complete AuthHist `p9yb-q9bt` (status, reason, `status_change_date`; 2,597 authorities went inactive in the 7 days to 2026-12-16) or RevokeSuspend `nnvr-vhtn` (notices since 2026-05-18, ~20,000 pending); no state column: join to the census or the Motus carrier rows by USDOT | **done** (2026-12-16): `/us/revoked-this-week/` (all 56 places ranked, FMCSA's reasons, every listed company reachable) and `/state/<st>/revoked-this-week/` (10+ companies), from AuthHist joined to the census by USDOT; reasons in FMCSA's words. 2026-12-16 data: 1,614 authorities of 1,598 companies went inactive, 1,066 companies placed in 49 places, 29 state posts; 532 companies are in no active census: not counted and not listed (owner 2026-12-16) | State it as fact with the date, nothing more |
| 22 | Safest companies to start your career | Safe fleets that hire new CDL grads | FMCSA + company job pages; built from the Training Provider Registry instead | **done 2026-12-16** as "Fleets with their own CDL training" (branch `driver-lists`): `/us/company-cdl-training/` and 48 state posts. No hiring data exists in FMCSA files, so no page says a company hires new drivers or is "rookie-friendly": the fact is a registered entry-level training program (mostly own people only), tied to the carrier by exact name, beside its inspection record (best records first, safest-list minimums). See CLAUDE.md "Fleets with their own CDL training" | Hiring info is not FMCSA data: check and date it |
| 23 | Bus and charter companies | Passenger carriers for schools, churches, teams | Census passenger carriers | **done**: `bus-safest` lists; passenger cargo | Write explainers for non-truckers |
| 24 | Spanish version | Pages under `/es/` | Same data | **not started** | Run once a few hundred pages exist; company names stay as is |

Tier 2: 8 done, 2 partly, 1 not started.

## Tier 3: charts that get shared

| # | Feature | What | Data | Status | Book's warnings |
|---|---|---|---|---|---|
| 25 | Best and worst states to drive in | Crash, inspection and OOS rates by state | All | **partly**: home has safest and riskiest states and an all-states table; `/states/` hub; no dedicated post or map | Lead with best |
| 26 | Toughest inspection states | Share of Level 1 inspections, OOS by state | `fx4q-ay7w` `insp_level_id` | **partly**: OOS by state on the violations view; level mix by state not published | Few inspections: "not enough data" |
| 27 | Violations by state, this month and by season | Top violations per state, by month, seasonal patterns | `876r-jsdb` | **done** as the interactive view `/violations/?st=` (most common, OOS, by category, by month, winter vs summer). Not an indexed post | Several years so one odd month does not skew it |
| 28 | Driver-violation leaders | Most common driver write-ups per state | `876r-jsdb` driver categories | **done**: "Write-ups against the driver" on `/violations/` | Never name drivers |
| 29 | Monthly state report | A few shareable charts per state each month | All | **not started** | Date and source on every chart |
| 30 | Inspection hotspot map | Where trucks get inspected, by county | Inspection location fields | **not started** | |
| 31 | Crash conditions (rain, night, ice) | Crashes by weather, light, surface | `aayw-vxb3`: `weather_condition_id`, `light_condition_id`, `road_surface_condition_id` (codes in the Crash File data dictionary) | **done** (2026-12-16) inside the #14 posts: light, surface and weather tables with crashes and the share fatal, plus time of day and day of week | No company names; no fault |
| 32 | Inspection blitz calendar | Roadcheck, Safe Driver Week, Brake Safety Week dates, then results | CVSA + inspections | **done** 2026-12-16 (branch `inspection-calendar`): `/us/inspection-calendar/` (CVSA dates and focus areas from `scripts/enforcement-events.json`, inspections by calendar month, month by month, blitz months vs the months around them, busiest month per state; weekday, blitz-day and weekly tables once a release has `states/<ST>-days.json`), site-wide alert line under the header (`assets/js/blitz.js`) | Dates change every year: `scripts/tests/enforcement-events.test.mjs` fails when an event is past without next year's entry; CVSA dates are not FMCSA data (own source line) |
| 33 | Fleet age | Average truck age from VIN model year | `wt8s-2hbx` | **not started** | Averages only; never publish VINs or plates |
| 34 | ELD checker | Registered or revoked device, deadline to switch | eld.fmcsa.dot.gov | **not started** | Confirm the replacement deadline per notice |
| 35 | Cross-border carriers | Mexican and Canadian carriers, border cities | Census country fields | **not started** | Neutral on trade politics |

Tier 3: 3 done, 2 partly, 6 not started.

## Tier 4: needs history first

All need the weekly history (next step 1), saved since 2026-W51 (aggregates in `history/`, per-carrier snapshots on Releases `snap-<week>`). They are unblocked but wait for enough weeks: growth and drops need a few weekly snapshots, survival a year or more. The weekly data workflow (next step 2) publishes a new `data-*` release every weekend, so each week is saved.

| # | Feature | What | Data | Status | Book's warnings |
|---|---|---|---|---|---|
| 36 | Fleet growth tracker | Who added the most trucks | Census, saved weekly | **not started, unblocked**: per-carrier trucks saved weekly from 2026-W51; place-level moves (US, state) already show on the home and state pages | Counts lag up to two years |
| 37 | Fleet size changes (big drops) | Big truck-count drops between snapshots | Census `power_units` weekly | **not started, unblocked**: snapshots from 2026-W51; history files count USDOT numbers leaving the active census per state once two snapshots exist (shown on home and state hubs as a dated line) | Numbers only, never a reason; minimum size and big-drop threshold |
| 38 | New-authority survival tracker | Share of new companies still running after 1, 2, 3 years | Census add dates + Motus revocations | **not started, unblocked**: snapshots keep each carrier's add date and status weekly from 2026-W51; first 1-year figure about December 2027 | Closures can be voluntary or mergers; explain the method |
| 39 | Reborn companies (chameleon carriers) | New companies sharing an address with one just revoked | Census address + RevokeSuspend | **not started**; build last | Exact matches only, skip shared addresses, never print the address or names |
| 40 | DOT physical finder | Certified medical examiners by city | National Registry (search only) | **not started**; lowest priority | Scraping may break its terms |

Tier 4: 0 done, 0 partly, 5 not started (36 to 38 unblocked by the weekly history).

## Other ideas from parts 1 to 14 (not in the ranked list)

| Idea (part) | Data | Status | Book's warnings |
|---|---|---|---|
| Out-of-service gauge, inspection timeline, "what inspectors find" (plan) | `fx4q-ay7w`, `876r-jsdb` | **done** on the company view | Date and source under each chart |
| Company age badge, OOS-order banner (plan) | Census, `p2mt-9ige` | **done** on the company view | Facts without accusing |
| Insurance and authority timeline (plan) | `inys-ebih`, `yu5v-wbh6`, `3uet-3z4i` | **partly**: current status only, no timeline | |
| Hours-of-service score (part 2) | `876r-jsdb` | **done** on the company view, vs state | Show the rate and average, not why |
| Driver-to-truck ratio (part 2) | Census | **done** | Fact with a short note, not a verdict |
| Company name history (DBA) (part 6) | Census + snapshots | **partly**: DBA search done; name changes need snapshots | A name change is not wrongdoing |
| Miles per truck (part 7) | Census `mcs150_mileage` | **done**: company tile and `miles-per-truck` lists | Self-reported; skip tiny fleets and impossible numbers |
| State stats pages (part 7) | All | **done**: state hub posts | Date every number |
| Biggest fleets leaderboard (part 7) | Census | **done**: `biggest` lists | Self-reported, can lag |
| Port of Savannah drayage (part 8) | Census intermodal box | **partly**: `cargo-intermodal` list; no Savannah post | "Says it hauls containers" |
| Car haulers (part 8) | Census motor vehicles box | **partly**: `cargo-car-haulers` list | Brokers vs carriers; never "safe to use" |
| Livestock and farm haulers (part 8) | Census livestock, grain boxes | **partly**: state lists; no county posts | "Not enough data" for tiny fleets |
| Tow and wrecker companies (part 8) | Census name match | **done** (2026-12-16, owner request): `/us/towing-companies/`, 52 state posts, 25 city posts (towing-only city bar `TOW_CITY_MIN`, owner 2026-12-16); companies picked by name (`scripts/towing-match.mjs`, `scripts/towing.mjs`) from the release's carrier shards | Say "companies with towing in their name"; no FMCSA phones |
| Dump, log, tanker, garbage (part 9) | Census cargo boxes | **partly**: state lists exist; no city or county posts | Tanker box does not say fuel vs food-grade |
| Mobile home movers (part 9) | Census mobile homes box | **not started** (no cargo list) | Link to the live record |
| National average on every number (part 10) | One averages file | **done** (`meta.national`, ticker, up/down vs national) | Date each average |
| Night mode with big text (part 10) | CSS | **done** as the terminal theme (light and dark, toggle) | Check contrast in both |
| Save this company, no account (part 10) | localStorage | **done**: `/saved/` | try/catch around storage |
| Broker watchlist (ideas PDF section 36) | localStorage + the weekly carrier and insurance files | **done 2026-12-18**: `/saved/` lists changes since the last visit, Watch in the company pop-up, export/import, cap 300 | Facts with dates only; data is weekly, so say the data date |
| Works offline (part 10) | Manifest + service worker | **not started** | Show the data date; limit cache size |
| MCS-150 due date checker (part 11) | Pure math | **done**: `/tools/mcs150/` | Word "may be overdue" carefully |
| Trucking deadlines calendar (part 11) | UCR, IFTA, 2290, MCS-150 | **done**: `/tools/deadlines/`; source text not re-verified (TODO) | Show "checked on [date]" |
| Cost to start a trucking company (part 11) | EIA, ATRI | **done**: `/tools/cost/` | An estimate, not financial advice |
| Rate per mile calculator (part 12) | EIA | **done**: `/tools/rate/` | Label as an estimate |
| Hours-of-service calculator (part 12) | Federal rules | **done**: `/tools/hos/` | A planning tool, not a log; re-check rules yearly |
| Axle weight and tandem slide (part 12) | Federal limits | **done**: `/tools/axle/`; axle-fix helper in the driver drawer **done** 2026-12-15 (decision e) | States differ; re-weigh after sliding |
| Trucking glossary (part 13) | Written once | **partly**: one `/glossary/` page with anchors; the book wants one page per term | Write it yourself |
| QuizBuffet link-up (part 13) | Both sites | **not started** (no links either way) | Original questions only |
| First-year driver guide (part 13) | Own experience + FMCSA | **not started** | Mark it as experience; pay claims general or sourced |
| CDL requirements by state (part 13) | State DMV, FMCSA ELDT | **not started** | "Checked on [date]", link the official page |
| Truck driver pay by state and city (part 13) | BLS wage data | **not started** | Show the year; an average for all drivers |
| Company safety trend (part 14) | `fx4q-ay7w` | **done**: company view and `most-improved` lists | 5+ inspections in each period |
| Violation code pages (part 14) | `876r-jsdb` + eCFR | **partly**: plain-English lines on `/violations/`; no page per code; wording not verified against rule text (TODO) | Own words, link the rule; not legal advice |
| Weekly diesel prices (part 14) | EIA weekly | **not started** | Regional averages, not a station |
| Truck crash deaths by county (part 14) | NHTSA FARS + crash file | **not started** | Places and trends only; FARS runs a year behind |
| Write for AI answers (part 7) | | **done**: one-sentence answer under every H1, `lead-fact` on company views | Short, plain, dated facts |
| Trucking by category on home and `/states/` (owner, 2026-12-16) | Census cargo boxes, hazmat flag, operation, class; inspections | **done** (2026-12-16, branch `home-categories`): one row per cargo family, hazmat, passengers, interstate, intrastate, for-hire, private: carriers, share, trucks and drivers (self-reported, impossible filings left out), median fleet, vehicle OOS vs all carriers, link to a list (CLAUDE.md "Trucking by category") | Label trucks and drivers self-reported; categories overlap, shares do not add to 100% |
| Blog layer (owner, 2026-12-15) | Posts | **done** (2026-12-16, branch `blog`): `/blog/` index, 5 topic hubs (7 with `crashes` and `authority` since 2026-12-16, branch `blog-layer`, once a release has crash and revoked files), 7 national question posts, related posts, latest posts on home, `/feed.xml`, `Blog`/`BlogPosting` schema (details in CLAUDE.md "Blog layer") | Same quality bar and size limit; no question the data cannot answer honestly |
| Live estimates on home, "moving numbers" (owner, 2026-12-16) | Census added dates, monthly inspections, OOS and crashes; weekly history | **done** (2026-12-16, branch `live-counters`): 4 year-to-date counters ticking from the latest actual count at the recent rate, prediction vs actual per counter and on `/about/#estimates`, compact counters for any page (CLAUDE.md "Live estimates") | Always labelled estimate vs actual with dates; no check line before a real check exists; crash fault note |
| Smarter 404 page (owner, ideas PDF section 24, 2026-12-18) | `pages.json` per state, `/us/city-names/` | **done** (2026-12-18, branch `smart-404`): real 404, "Did you mean" guesses from the address (state, city, topic, USDOT/MC, near addresses), search box, states, popular pages | Never redirect a missing page to home; stay noindex |
| State vs state compare (owner-approved, ideas PDF section 26, 2026-12-18) | state summaries, categories, new/revoked weeks, `viol/<ST>.json`, badge, towing, schools (one build-time `assets/live/state-compare.json`) | **done** (2026-12-18, branch `state-compare`): box on `/states/` (`#compare`, `?a=&b=`, canonical `/states/`), linked from every state hub | No new indexable pages; "Not enough data" under the minimums; crash fault note; no winner |
| Testing roadmap (owner, 2026-12-18: "we need to have a tech road map where we organize the test") | | **done** (2026-12-18, branch `test-roadmap`): [docs/TESTING.md](TESTING.md) (tiers 1 to 4 along the roadmap.sh QA roadmap, known failures, next steps), one runner `scripts/test.mjs` (unit, build, browser, all), `tests/bar.mjs` and `tests/notfound.mjs` kept in the repo, Tier 1 in CI on every push (`tests.yml`) and before each deploy, Tier 3 non-blocking after each deploy. Next steps: TESTING.md "Roadmap" | Tests never hit Socrata; no secrets in test jobs |
| Security test roadmap (owner, 2026-12-18: "a road map for cyber test") | Site, workflows, DNS | **done** (2026-12-18, branch `security-roadmap`): docs/SECURITY.md, `scripts/security-check.mjs` (non-blocking in deploy), fixes F1 to F4; open: CSP and headers (G1), owner DNS and account items (O1 to O3) | Never print secrets; a URL from data is a link only when http(s) |
| Driver tools drawer (owner, decision e) | Official state limits, Census Gazetteer | **in progress** on `driver-tools` | Official state figures only, never fleet card figures |
| Data site `data.dotdecoded.com` (owner, decision d) | | **in progress** on `external-data` | CORS, deploy order |

Dropped by the book: truck stops and rest areas. Not now: broker alert subscriptions, driver reviews (later, approve each).

## Money (from the book; all wait for decision f)

Light ads; trucking job listings; CDL schools paying for featured spots; truck accident lawyer ads on crash pages (keep the pages factual, never "hire a lawyer" or suggest fault); later maybe approved driver reviews. Outreach to companies on top lists uses the contact info on their own website, never FMCSA records.

## Book rules that apply to every item

No phone numbers, emails, owners' names, street addresses, plates or VINs. Crash records do not show fault. Minimum inspections before comparing or ranking. Best lists before worst. No SMS/CSA scores hidden in 2015. Date and source under every number and chart. Link to the live SAFER record. "Not enough data" instead of guessing. The full list is in CLAUDE.md, "Non-negotiables".
