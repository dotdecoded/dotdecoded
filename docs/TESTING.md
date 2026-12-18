# Testing roadmap

How DOTDecoded is tested: every test we have, what it protects, what it needs, when it must run, and what to add
next. Organised along the roadmap.sh QA Engineer roadmap (https://roadmap.sh/qa), keeping only the parts that apply
to a static site built from public data. Started 2026-12-18 (owner: "we need to have a tech road map where we
organize the test"). Keep it current: a new test gets its row here in the same commit.

## The one command

Before every push:

```
node scripts/test.mjs unit
```

Before a push that changes pages, the build or the browser code, on a scratch build ("Local preview" in CLAUDE.md):

```
node scripts/test.mjs all <site dir> --base http://127.0.0.1:<port>
```

`scripts/test.mjs` modes:

| Mode | Runs | Needs |
|---|---|---|
| `unit [--data <dir>] [--site <dir>]` | Tier 1: every `scripts/tests/*.test.mjs`, found automatically | Node 22 only |
| `build <site dir>` | Tier 2: check-pages, place-rate on the built pages, release guard, site size | a built site with `data/` still linked |
| `browser --base <url> [--data-base <url>] [--full]` | Tier 3: acceptance (home and state budgets), mobile, tables, bar, notfound, then any other `tests/*.mjs` | Chrome, Playwright, a served site |
| `browser --site <dir>` | the same, serving the folder itself the way GitHub Pages does (404.html with status 404, no caching) | as above |
| `all <site dir> [--base <url>]` | Tiers 1 to 3 | all of the above |

Options: `--only name,name` (run only those), `--json <file>` (the summary as JSON), `--verbose` (every test's
output), `--full` (browser: acceptance on every page type for GA and TX, tables on every kind of page). It ends with
one table (tier, test, PASS/FAIL/SKIP, seconds, note) and exits 1 on any failure. A skip says why and never fails.

Playwright: `npm install` in `tests/`, or `PLAYWRIGHT_PATH=<folder of playwright or playwright-core>`; the tests use
the installed Google Chrome (`channel: 'chrome'`) or `--chrome <executable>` / `CHROME_PATH`.

If the scratch build points `DATA_BASE` at a local data server, pass that server as `--base` (same origin), since
the runner's own server is on another port and a local data server sends no CORS header.

## When each tier runs

| When | What | Where |
|---|---|---|
| Every commit (before every push) | Tier 1 | by hand, `node scripts/test.mjs unit`; CI on every push and pull request (`.github/workflows/tests.yml`) |
| Every page, build or browser-code change, before push | Tiers 1 to 3 on a scratch build | by hand, `node scripts/test.mjs all` |
| CI on deploy (push to main) | Tier 1 with the release's data (blocks), Tier 2 on `_site` (blocks), Tier 3 on the deployed artifact (non-blocking) | `.github/workflows/deploy.yml` |
| Weekly data | release guard and datalayout before a release is published | `.github/workflows/weekly-data.yml` |
| Data build code change | `oneshot-staged` with a warm cache | by hand, `CACHE_DIR=<cache> node scripts/test.mjs unit --only oneshot-staged` |
| Before a release to the owner (a merged batch) | `browser --full` plus Tier 4 | by hand |
| Manual, on real devices | Tier 4 | owner or coordinator |

## The tests

Times measured 2026-12-18 on the coordinator's Mac against `data-20261218-all56`. Owner = who keeps the test
working: **site** (the coordinator and the helper changing site code), **data** (whoever changes the data build or
the weekly workflow), **owner** (the site owner, by hand).

### Tier 1: fast unit tests (no network, no data)

All in `scripts/tests/`, about 4 s together. Run by `node scripts/test.mjs unit`; a new `*.test.mjs` file there runs
with no change anywhere. Owner: site, except where marked data.

| Test | Protects | Needs | Time |
|---|---|---|---|
| analytics-events | every `track()`/`send()` event is in CLAUDE.md's event table and back | nothing | 0.1 s |
| authority | Motus authority: dockets, suspensions, revoked this week, grant and reinstatement dates (data) | nothing (fake fetch) | <0.1 s |
| badge | the safety badge rule, and `safety.js`'s copy of it | nothing | <0.1 s |
| broker | broker check facts (`broker.js`) | nothing | <0.1 s |
| categories | the "Trucking by category" rows | nothing | <0.1 s |
| crash-place | crash posts by state and county (data) | nothing | <0.1 s |
| datalayout | carrier records round-trip through the data layout 2 codec; v2 paths and bundles (data) | a data dir (`--data`, or a site with `data/` linked); skipped without; round-trip skipped on v2 data | <0.1 s |
| enforcement-events | the CVSA and FMCSA event calendar file: official sources, dates, no stale year | today's date (fails on purpose once a past event has no next-year entry: refresh `scripts/enforcement-events.json`) | <0.1 s |
| estimates | the live estimates math and its checks | nothing | 0.1 s |
| inspection-calendar | calendar post wording, window edges, day counts | nothing | <0.1 s |
| insurance | insurance on file and its history (data) | nothing | <0.1 s |
| legacy | old `.html` addresses forward to the right page | nothing | <0.1 s |
| merge-published | first-publish dates merge (the deploy's record job) | nothing | <0.1 s |
| no-address | street addresses and PO boxes never published (privacy) | nothing | 0.1 s |
| notfound | the 404 page's guesses (`notfound-guess.js`) | nothing | <0.1 s |
| oneshot-staged | the staged weekly build gives the same files as a one-shot build (data) | `CACHE_DIR` with a warm Socrata cache; skipped without | minutes |
| place-rate | one national rate, place minimums; with a site also home, `/states/` and blog rankings | nothing (code checks); a built site adds page checks (Tier 2) | <0.1 s |
| prune-backups | old backups pruned, never the newest (data) | nothing | <0.1 s |
| school-web | CDL school website links cleaned, never guessed | nothing | <0.1 s |
| soda-fetch | Socrata paging, retries and throttling (data) | nothing (fake fetch) | 0.1 s |
| stage-lib | staged weekly data: windows, deadlines, hand-out (data) | nothing | <0.1 s |
| stamp | cache-busting stamps and the version | nothing | 0.1 s |
| strip-comments | assets ship without comments and still parse | nothing | 3 s |
| towing | towing company name matching | nothing | <0.1 s |
| trainers | fleets with their own CDL training, matched by name | nothing | <0.1 s |

### Tier 2: build checks (a built site)

Build like the deploy ("Local preview" in CLAUDE.md), keep `data/` linked, then `node scripts/test.mjs build <site>`.

| Test | Protects | Needs | Time | When | Owner |
|---|---|---|---|---|---|
| check-pages | every page: unique titles, canonicals, JSON-LD, FAQ, no dashes, every internal link resolves, sitemap, sortable tables, asset stamps and import map, 404 and legacy stubs, feed | built site | 6 s (5,956 pages) | every page change; CI on deploy (blocks) | site |
| place-rate-site | the national rate and place minimums on home, `/states/` and blog rankings as built | built site with `data/` | <1 s | same | site |
| release-guard (`check-data-release.mjs`) | a data release: counts against the previous one, caps, no addresses | a data dir | 18 s | weekly data (blocks the release); by hand on new data | data |
| site-size | the deployed site stays under GitHub Pages' 1 GB | built site | 1 s | CI on deploy (blocks) | site |

### Tier 3: browser (Chrome, Playwright, a served site)

| Test | Protects | Needs | Time | When | Owner |
|---|---|---|---|---|---|
| acceptance (`tests/acceptance.mjs`) | first-visit weight budgets per page type, data file caps, privacy scan of the data, banned verdict words, typing cost, cookie banner, page errors | served site and data | 18 s quick (home, state, GA); about 10 to 20 min `--full` | quick: before push and CI on deploy; full: before a release | site |
| mobile (`tests/mobile.mjs`) | phones and tablets: 16 px fields (no iOS zoom), no sideways scroll, edge tabs 44 px and on top, drawers and pop-ups fit, page behind stays still, Escape and focus | served site | 2 min | same | site |
| tables (`tests/tables.mjs`) | sortable tables and sticky header copies | served site | 1 min (home and GA hub); longer `--full` | same | site |
| bar (`tests/bar.mjs`) | the bottom bar: moves from the first paint with nothing loaded, handover with no jump, keeps moving after go to top/bottom, no blank window over 20 s at 6x with a rotation or resize, strip under 6,000 px moving (16,000 at first paint), next hour brings new facts, mouse pause, reduced motion still | served site | 4 min (home and GA hub, 375 and 1,440 px) | same | site |
| notfound (`tests/notfound.mjs`) | the 404 page: status 404, noindex, no redirect, the expected "Did you mean" link for 11 broken addresses, number in the search box, phones | a server that sends 404.html with status 404 | 20 s | same | site |

### Tier 4: manual

| Check | Protects | When | Owner |
|---|---|---|---|
| Real iPhone, Safari: home, a state hub, a city post, compare, a company pop-up, both drawers, the 404 page; watch the bottom bar for a full minute (no vanishing text, no jump), rotate, tap go to top/bottom; type in a field (no zoom); open and close each drawer (page behind still) | WebKit painting and touch behaviour no headless test here covers | after any change to the bar, drawers, pop-ups, fields or CSS; before a release | owner |
| An Android phone, Chrome: the same short list | real touch and small screens | before a release | owner |
| Search Console: Pages (not indexed reasons), Enhancements (FAQ, breadcrumbs, Dataset), Core Web Vitals | indexing and structured data as Google sees them | weekly, and a few days after a big page change | owner |
| GA4 DebugView (with `?debug_mode=1` or the Tag Assistant): a new event fires with its parameters | analytics events reach GA4 | after any new or changed event | site |
| Live site smoke: open home, a state hub, a company, the 404 page; version watermark matches the commit | the deploy itself | after each deploy | coordinator |

## Organised along the QA roadmap (roadmap.sh/qa)

What each part of the roadmap means here, which of our tests cover it, and the gaps (marked **gap**).

### Fundamentals
- **Test planning and prioritisation**: this file. Tier order is priority order: Tier 1 on every commit (cheapest, catches the most), Tier 2 on every build, Tier 3 before a push that touches pages, Tier 4 before a release.
- **Test cases and scenarios**: each test file lists its cases at the top (`tests/bar.mjs` 1 to 7, `tests/notfound.mjs` CASES); the unit tests are their own case lists.
- **Test oracles**: the rules in CLAUDE.md (non-negotiables, page budgets, honest dates, quality bar) are the expected results; check-pages, acceptance and the unit tests encode them. FMCSA figures are checked against the data, not against a second source (**gap**: a periodic hand check of a few published figures against FMCSA's own lookup).
- **Test data management**: tests run on a real data release (`data-YYYYMMDD-all56` from GitHub Releases), linked as `data/` in a scratch site; unit tests use small made-up data and fake fetches, never the network. The release guard checks each new release against the previous one before it is published. `oneshot-staged` needs a warm Socrata cache.

### Manual testing
- **Exploratory, smoke, sanity**: Tier 4 checklist; the live site smoke after each deploy is manual today (**gap**: automate it, see Roadmap).
- **Regression**: every bug fixed gets a check in the closest test (the bar's vanishing text became `tests/bar.mjs`, the header Lookup bug a mobile check).
- **User acceptance (UAT)**: the owner on a real iPhone (Tier 4) signs off visible changes.

### Functional testing
- **Unit**: Tier 1.
- **Integration**: check-pages and place-rate-site on the whole build (data, build scripts and pages together); `oneshot-staged` (data pipeline end to end on a few states).
- **Regression**: all tiers on every deploy (Tier 3 non-blocking for now).

### Non-functional testing
- **Load and performance**: page weight budgets per page type in `tests/acceptance.mjs` (gzip bytes of a first visit at 390 px), data file caps, typing cost. A static site on GitHub Pages has no server load to test. **Gap**: Lighthouse (LCP, CLS, TBT) on a few pages; no WebPageTest needed.
- **Accessibility**: AA contrast is measured by hand-run scripts when colours change (CLAUDE.md "Design direction"); 16 px fields, 44 px tabs, focus return and Escape in `tests/mobile.mjs`; reduced motion in `tests/bar.mjs`. **Gap**: an automated axe-core run (headless, no account) on a few pages in all 4 colour variants.
- **Compatibility and responsive**: Chrome (desktop and iPhone emulation) at 375, 390, 768, 1,280 and 1,440 px. **Gap**: WebKit (Safari's engine) and Firefox: Playwright can run both in CI; WebKit is not installed on the Mac (and Playwright's WebKit is not iOS Safari, so Tier 4 stays).
- **Security** (static site, no logins, no forms that store anything):
  - Secrets: only GitHub secrets (`DATA_DISPATCH_TOKEN`, optional; `SOCRATA_APP_TOKEN` in the data workflow); never in code (README rule). The test workflows need none: `tests.yml` reads nothing, the deploy's browser job uses the run's own artifact and the public data site.
  - Privacy guards: `no-address` (unit), the release guard's address count, acceptance's privacy scan of the data, banned verdict words.
  - Third-party code: no npm dependency is shipped to visitors (the site is plain files); `tests/` uses Playwright only. Analytics is first-party `ga.js` (acceptance fails if a Google tag script loads).
  - **Gap**: `npm audit` on `tests/` (dev only, low value), and a check that every external link and script host is on an allow list.

### Frontend automation
Playwright (library, `playwright-core` is enough) driving the installed Chrome, headless, Google tag hosts blocked, cookie choice preset (`tests/lib/browser.mjs`). Animations sped up through the Chrome DevTools Protocol in `tests/bar.mjs`.

### CI/CD (GitHub Actions)
- `tests.yml`: Tier 1 on every push and pull request (any branch), no secrets.
- `deploy.yml`: Tier 1 with the release's data, then Tier 2 on the built site (both block the deploy), then after the deploy a `browser` job: Tier 3 on the deployed artifact with the live data site, **non-blocking** (`continue-on-error`) until it has been stable for a few weeks; its JSON summary is uploaded as `browser-tests-<attempt>`.
- `weekly-data.yml`: release guard, datalayout, a full page build and check-pages before a release is published.

### Reporting
The runner's summary table (and `--json`); acceptance prints weight tables per page and per type (`--json` for all of it). CI keeps the browser JSON 14 days. **Gap**: an HTML report with screenshots of failures.

### Monitoring and logs
GA4 (events in CLAUDE.md, `not_found_view` shows which broken addresses people reach), Search Console (indexing, structured data, Core Web Vitals from real Chrome users), the version watermark on every page. **Gap**: a scheduled live smoke test (home, a state, a company, a data file, the 404 status) that opens an issue when it fails.

## Known failures and limits (2026-12-18)

- **Over budget on the full acceptance run**: compare and rankings pages are over their first-visit budgets on the current data (pre-existing; budgets are only raised with the owner's OK). The quick run (`--only home,state`) is what CI and the default runner use.
- **datalayout needs a data dir**: skipped in `tests.yml` (no data), run in the deploy with the release's data; on data layout 2 its round-trip half is skipped by design.
- **The data site can be unreachable from some networks** (data.dotdecoded.com). Browser tests on a scratch build should use a build whose `DATA_BASE` points at a local server, or the live data site from a network that reaches it.
- **No WebKit on the Mac**: Safari behaviour (the bar's painting limit, iOS zoom on focus) is checked only on a real iPhone (Tier 4) and by proxies (strip width, 16 px fields).
- **enforcement-events is date-sensitive on purpose**: once a past CVSA or FMCSA event has no next-year entry it fails, in CI too. Refresh `scripts/enforcement-events.json` (TODO.md has how).
- **Case-sensitive paths**: GitHub Pages is case sensitive, a Mac's local server is not; `/City.html` style cases are only testable on the live site.
- **Local servers**: `python3 -m http.server` answers a missing path with its own page, not `404.html`; use `scripts/test.mjs browser --site` or a server that sends `404.html` with status 404.

## Adding a test

- A unit test: `scripts/tests/<name>.test.mjs`, plain `node:assert`, no network, no data (fake fetches and small made-up data), exit 1 on failure, one line on success. It runs everywhere with no other change. If it needs an argument, add it to `unit()` in `scripts/test.mjs` with a skip reason.
- A browser test: `tests/<name>.mjs`, takes `--base` (and `--data-base` if it reads data), uses `tests/lib/browser.mjs`, exits 1 on failure. The runner picks it up in Tier 3 with those two options; give it quick defaults (a minute or two).
- Add its row above, with what it protects, what it needs, its time and when it runs.

## Roadmap (what to add next, by value)

1. **Done 2026-12-18**: one runner (`scripts/test.mjs`), Tier 1 in CI on every push and before every deploy, Tier 2 through the runner in the deploy, the bar and 404 harnesses kept in the repo (`tests/bar.mjs`, `tests/notfound.mjs`), Tier 3 non-blocking after each deploy.
2. **Scheduled live smoke test** (Monitoring): a small workflow every few hours and after each deploy: home, a state hub, a city post, a company pop-up, a data file from data.dotdecoded.com, `/no-such-page/` returns 404, the version meta matches main. Opens or updates an issue on failure. No secrets.
3. **Make the Tier 3 job blocking** (CI/CD) once it has passed on a few weeks of deploys; then run it before the deploy on the built `_site` instead of after.
4. **Accessibility with axe-core** (Non-functional): `@axe-core/playwright` on home, a state hub, a list post, compare and the 404 page in all 4 colour variants, failing on serious and critical issues; plus the measured contrast of the bar, tabs and buttons that is hand-run today.
5. **WebKit and Firefox in CI** (Compatibility): Playwright's WebKit and Firefox on Linux for mobile, bar and notfound. Closer to Safari than Chrome, still not a real iPhone.
6. **Lighthouse budgets** (Performance): Lighthouse CI on home, a state hub and compare at mobile settings (LCP, CLS, TBT), next to the byte budgets; no WebPageTest account needed.
7. **Link checker for outside links** (Functional): the official FMCSA, CVSA, eCFR and school links still answer (weekly, warnings only: outside sites block bots).
8. **Visual snapshots** (Regression): screenshots of a few pages at 390 and 1,280 px compared with the last deploy, reviewed by hand when they differ.
9. **Dependency audit** (Security): `npm audit` on `tests/` in the weekly workflow; low value while nothing from npm ships to visitors.
10. **HTML report** (Reporting): the runner writes a page with the summary and failure screenshots, uploaded by CI.
