# TODO

Feature numbers (#) are from the plan's "Every feature, ranked" list. Updated 2026-12-15.

## Now: get dotdecoded.com working
- [ ] Publish data release `data-20261215-49states` (data.tar.gz, 210 MB) on the repo
- [ ] Switch GitHub Pages source to "GitHub Actions"
- [ ] Commit + push today's code (deploy workflow, Google tag, cookie banner, tracking, privacy section, fixes)
- [ ] Confirm dotdecoded.com loads data; then GA4 "tag detected" check passes
- [ ] Final rollout round H: RI, VT, DC, GU, VI, AS, MP → national lists + US violations view; verify US pages, then new data release
- [x] Tag Manager container already sends page views to GA4 `G-47HTMM9Q9L` (seen in a test hit)
- [ ] In Tag Manager: add a GA4 Event tag for the custom events (`dd_.*|company_.*|search.*|suggestion_select|check_result|compare_.*|tool_calculate|lookup_.*|chart_table_open|badge_snippet_copy|saved_.*`), publish
- [ ] GA4: filter to hostname dotdecoded.com (drops localhost test hits)

## Going public (infrastructure)
- [ ] Weekly data workflow: rebuild data in GitHub Actions, publish a new `data-*` release, deploy (replaces old build-data.yml, which commits data)
- [ ] Save weekly history snapshots for all states as release files (history can't be rebuilt later — needed for Tier 4)
- [ ] Free data.transportation.gov app token → GitHub secret `SODA_APP_TOKEN`
- [ ] Decide: stay on GitHub Pages (1 GB limit, ~780 MB used) or move to Cloudflare Pages
- [ ] Prune old backups in dotdecoded-cache/backups after the national round

## Open decisions for the owner
- [ ] Badge rule (10+ trucks, 20+ driver and vehicle inspections, both OOS rates ≤ national, no OOS order, not Unsatisfactory)
- [ ] Sole proprietors' legal names are personal names — keep as FMCSA publishes them?
- [ ] Google tag weight (186 KB gz first visit) vs a lighter option
- [ ] Company pages ~70–73 KB vs 65 KB budget: smaller carrier files (15 KB cap ≈ +2,400 files) or accept
- [ ] Search range files 35 KB vs 16 KB (≈ +2,000 files, lighter typing)

## Features still to build
Tier 1
- [ ] #13 CDL school finder
- [ ] #9 Lease-on companies list
Tier 2
- [ ] #14 Crash pages by state and county (+ Georgia crash map); "crash reports don't show fault" under every number
- [ ] #15 "Is this mover legit?" pages
- [ ] #16 Broker check page
- [ ] #18 Insurance on file in full + authority timeline on company pages
- [ ] #21 Authority revoked this week
- [ ] #22 Rookie-friendly companies
- [ ] #24 Spanish version
Tier 3
- [ ] #25 Best and worst states to drive in (needs all 56)
- [ ] #26 Toughest inspection states
- [ ] #27 Violations this month / by season
- [ ] #29 Monthly state report
- [ ] #30 Inspection hotspot map
- [ ] #31 Crash conditions (rain, night, ice)
- [ ] #32 Roadcheck / inspection blitz calendar
- [ ] #33 Fleet age (averages only)
- [ ] #34 ELD checker
- [ ] #35 Cross-border carriers
Tier 4 (needs months of weekly history)
- [ ] #36 Fleet growth tracker · #37 Fleet size drops · #38 New-authority survival · #39 Chameleon carriers · #40 DOT physical finder

## Quality backlog
- [ ] Lighter city / ranking first view (first 25 rows ≤ 20 KB; parked code in WS1 scratch "parked-firstview")
- [ ] Analytics events for list pages (city, ranking, state, new)
- [ ] Not tested yet: Safari, Firefox, real phones, real printers, screen readers
- [ ] Not verified: plain-English violation lines vs rule text; deadline/UCR/IFTA/IRS source text
