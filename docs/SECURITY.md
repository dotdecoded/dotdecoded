# Security plan and test roadmap

Owner's ask (2026-12-18): "a road map for cyber test". This file is that plan: what the site holds, what can go
wrong, what protects it, which check tests it, and what is still open. The areas follow the broad topics of
public security curricula (the roadmap.sh Cyber Security roadmap and the OWASP Top 10, used as an outline only;
nothing here is copied from either). Plain English; update the status column when something changes.

The check is `scripts/security-check.mjs` (rules tested by `scripts/tests/security-check.test.mjs`). It runs, non
blocking, in `deploy.yml` after the site is assembled.

```
node scripts/security-check.mjs <site>          # built site plus the repo's workflows and assets/js (exit 1 on errors)
node scripts/security-check.mjs                 # the repo's own fixed pages, workflows and assets/js
node scripts/security-check.mjs --live https://dotdecoded.com   # HTTPS redirect, HSTS, headers (report only)
```

`--live` needs an open network: on a network with a DNS filter (the owner's office network blocks dotdecoded.com)
it gets the filter's block page or a certificate error and says so. That is not a finding about the site.

## 1. What we hold (threat model)

| Asset | Where | Who could want it, or abuse it |
|---|---|---|
| The pages and JS | GitHub Pages (`dotdecoded/dotdecoded`, built in Actions), custom domain dotdecoded.com | Someone who wants to show visitors their own script or links (defacement, phishing, SEO spam) |
| The data | GitHub Releases (`data-*`), served from data.dotdecoded.com (`dotdecoded/dotdecoded-data` Pages site) | Same: data strings (company names, DBAs, cities, school websites) end up in HTML |
| The build and deploy | GitHub Actions in both repos, secrets `DATA_DISPATCH_TOKEN` and `SODA_APP_TOKEN` | Anyone who can run code in a workflow can publish the site or a release |
| The domain | DNS at Cloudflare (nameservers `*.ns.cloudflare.com`), registrar account | Whoever controls DNS controls the site and its certificate |
| Visitor data | Only in the visitor's own browser: `localStorage` (theme, consent, saved companies and their watchlist snapshots, recent lookups) | Another site in the same browser cannot read it; a script injected into our pages could |
| Analytics | GA4 through the first-party sender `assets/js/ga.js` after consent | Privacy: what we send to Google |

What we do **not** have: accounts, passwords, a server, a database, forms that post anywhere, payments, cookies of
our own, or personal data about visitors on our side. So the classic server attacks (SQL injection, session theft,
broken login, server-side request forgery) have nothing to hit. The real risks for a static site like this are:

1. **Script injection into our pages** (XSS) from data strings, from a tampered release or from a third-party script.
2. **Supply chain**: a workflow, action, dependency or token that lets someone else publish.
3. **Domain and transport**: DNS hijack, missing HTTPS or HSTS, a certificate issued to someone else.
4. **Privacy**: publishing personal data from the FMCSA files (addresses, phones, owners' names) or sending too
   much to analytics.

## 2. Area by area

Status: **done** (protected and tested), **gap** (known weakness, open item below), **owner** (needs the
owner's account or a decision).

| Area (outline topic) | OWASP Top 10 (2021) | Risk here | What protects it | Tested by | Status |
|---|---|---|---|---|---|
| Injection: data strings in HTML | A03 Injection | A carrier name, DBA, city or school name holding `<script>` or `"><img onerror>` | Every data string goes through `esc()` (`assets/js/core.js`, and the same helper in `scripts/build-pages.mjs`); text set with `textContent` where possible | `security-check` html-sink rule over every HTML template literal in `assets/js` (warn level, 8 hits read by hand and listed in `REVIEWED`); built HTML scanned for inline handlers | done |
| Injection: links from data | A03 | A school website or source URL holding `javascript:` becomes a live link | Only `http(s)` addresses become links: `webUrl()` in `build-schools.mjs`, the page build and Near me (F1), the About page's source list (F3) | `security-check` bad-scheme rule on every `href`/`src`/`action` in the built site (entities and control characters decoded the way a browser reads them) | done |
| Inline script and handlers | A03 | `onclick=` or `javascript:` in pages makes a strict CSP impossible and is a classic XSS shape | Pages use modules and `addEventListener`; no inline handlers | `security-check` inline-handler rule | done |
| Content Security Policy | A05 Security Misconfiguration | Without a CSP an injected script runs with full rights | Nothing yet: GitHub Pages cannot send headers. Options in section 3 | `--live` reports the header | gap (G1) |
| Clickjacking | A05 | Our pages framed by another site to trick a click | Little to gain (no account, no purchase; the worst is saving a company to a watchlist). `frame-ancestors` and `X-Frame-Options` only work as headers, not in a meta tag | `--live` reports `X-Frame-Options` | gap (G1), low |
| `target=_blank` | A05 | An opened page gets `window.opener` and can redirect our tab (reverse tabnabbing) | `rel="noopener"` on every `target=_blank` (modern browsers imply it; we write it anyway) | `security-check` blank-no-noopener rule | done |
| Third-party scripts and SRI | A08 Software and Data Integrity | A CDN script changed under us runs on every page | We load no third-party script, stylesheet, font or frame: GA4 is our own 3 KB sender posting to google-analytics.com, data is fetched as JSON. So there is nothing to put a Subresource Integrity hash on. If one is ever added: put its host in `ALLOW_EXTERNAL` and give it `integrity` plus `crossorigin` | `security-check` external-resource rule (fails on any external script, stylesheet, preload or frame) | done |
| Data integrity of releases | A08 | A tampered `data-*` release puts hostile strings in pages | Releases are written only by our own workflow with the repo token; pages escape every string and check every link scheme, so tampered data shows as text, not code | built-HTML scan on every deploy | done |
| Open redirects | A01 Broken Access Control | `?next=https://evil` style forwards | Every forward is to a same-origin path built by our code: `legacyForward()`/`goToPage()` (`paths.js`), the old-name stubs (`legacy-stubs.mjs`), the 404 guesses (links only, never an automatic jump; built from path helpers). No URL from the query string is ever followed | `scripts/tests/legacy.test.mjs`, `notfound.test.mjs`; `security-check` refresh-offsite rule on meta refresh | done |
| Untrusted files: watchlist import | A08 | A crafted watchlist JSON file loaded on `/saved/` | `importData()` keeps only USDOT numbers in range; snapshots cut to `snapOf()` fields (F4); file over 2 MB refused; everything shown is escaped | `scripts/tests/watch.test.mjs` | done |
| localStorage | A04 Insecure Design | Anything stored is readable by any script on our origin | We store nothing secret (preferences, USDOT numbers, public facts). Bad or foreign values are dropped on read (`getSaved`, `getWatch`) | `watch.test.mjs` | done |
| Workflow permissions | A01 / CI security | A job with write access that does not need it widens what a bad step can do | Top-level `permissions:` in every workflow; jobs that need more ask for it themselves (`record` job: `contents: write`); the one-shot data job is read only (F2) | `security-check` no-permissions rule | done |
| `pull_request_target` and script injection | CI security | Fork PRs running with secrets; issue or PR titles pasted into a shell | No workflow runs on PRs at all; no `github.event.*` text is put into a `run:` line | `security-check` pull-request-target and script-injection rules | done |
| Secrets in logs | A02 Cryptographic Failures / CI | A token printed into a public run log | Secrets reach steps only through `env:` and are used, never printed (`[ -z "$TOKEN" ]` tests, `Authorization:` headers). GitHub masks known secret values, but we do not rely on that. The owner sets them with `gh secret set NAME` (value typed in, never on the command line or in a file in the repo) | `security-check` secret-echo (error), secret-inline and set-x (warnings) | done |
| Action pinning | A06 Vulnerable Components / A08 | A moved tag of a third-party action runs new code with our token | We use only GitHub's own `actions/*` (checkout, setup-node, cache, upload/download-artifact, configure/upload/deploy-pages), pinned to major tags. No third-party action | `security-check` lists every action; third-party ones not pinned to a 40-character SHA are warnings | done; SHA pins for `actions/*` optional (G3) |
| npm and dependencies | A06 | A compromised package in the build | The build and every script use only Node's built-in modules (no `package.json` at the root, no `npm install` in CI). Only the local browser tests (`tests/package.json`: Playwright) use npm, never in CI | review | done; lockfile for `tests/` optional (G4) |
| HTTPS and HSTS | A02 | A first visit over plain http can be intercepted | GitHub Pages "Enforce HTTPS" redirects http to https; whether a `Strict-Transport-Security` header is sent for the custom domain is not documented, so read it with `--live`. Public DNS answers for dotdecoded.com from this network were Cloudflare addresses, so the site may be proxied by Cloudflare, whose own HTTPS and HSTS settings then apply | `--live` (http redirect, `Strict-Transport-Security`) | owner (O1) |
| DNS: DNSSEC and CAA | A05 | A spoofed DNS answer, or a certificate issued by a CA we never use | Cloudflare DNS. As checked 2026-12-18: no `DS` record (DNSSEC off), no `CAA` record | `dig +short dotdecoded.com DS`, `dig +short dotdecoded.com CAA` | owner (O2) |
| Domain and account takeover | A07 Identification and Authentication | Registrar, Cloudflare or GitHub account taken over: everything else falls with it | Owner accounts | none (account settings) | owner (O3) |
| GitHub Pages domain verification | A05 | Another GitHub account claims dotdecoded.com or a subdomain while DNS points at Pages | Verified domain in the org's Pages settings | none | owner (O3) |
| Privacy: personal data in pages | (privacy) | Street addresses, phones, emails, owners' names from FMCSA records | Non-negotiable rules in CLAUDE.md; the data build scrubs names and numbers; `scripts/no-address.mjs` cuts street addresses from names and cities | `scripts/tests/no-address.test.mjs`; the acceptance suite's privacy scan (`tests/acceptance.mjs`) | done |
| Privacy: analytics | (privacy) | Sending more than needed to Google | Consent first (`consent.js`, `dd-consent`); the light sender sends page and event params only, never names or search text beyond lengths and kinds (see "Analytics events" in CLAUDE.md) | `scripts/tests/analytics-events.test.mjs` | done |
| Logging and incident response | (operations) | Noticing a defacement or a bad release late | Deploys only from `main` (owner approves pushes); data releases are kept (4) so a bad one can be rolled back by redeploying an older tag; Actions run history | section 5 | done (manual) |

## 3. Headers on a static host (CSP, HSTS, framing)

GitHub Pages sets its own headers and offers no way to add more. Three options:

1. **Meta CSP** (`<meta http-equiv="Content-Security-Policy" content="...">` in every page head). Works for
   `script-src`, `connect-src`, `img-src`, `style-src` and so on, but not for `frame-ancestors`, `report-uri` or
   `sandbox`. The pages today carry inline scripts (the theme setter in every head, the import map, the blitz box
   and the live tiles; the check counts them as notes), so a strict policy needs a `'sha256-...'` hash for each
   distinct inline script, written by the build (`stamp.mjs` already hashes assets). Inline `style=""` attributes
   (charts, badges) would need `'unsafe-inline'` for styles or a rewrite. Measured on a full build of
   `data-20261218-all56`: 6,077 pages, two inline scripts on nearly every page (the theme setter and one more),
   26 distinct import maps (they change with every asset hash), about 30 page-specific inline scripts, and 6,111
   `style=""` attributes. A starting policy, once the hashes exist:
   `default-src 'self'; script-src 'self' 'sha256-<theme>' 'sha256-<importmap>' ...; connect-src 'self'
   https://data.dotdecoded.com https://www.google-analytics.com; img-src 'self' data:; style-src 'self'
   'unsafe-inline'; base-uri 'self'; form-action 'self'; object-src 'none'`. Trade-off: one wrong hash breaks the
   theme or the module loader on every page, so ship it first as a test on one page, and run the acceptance suite.
2. **Cloudflare in front** (if the domain is proxied, the orange cloud): a Transform Rule ("Modify response
   header") can add `Content-Security-Policy` (or `-Report-Only` first), `X-Frame-Options: DENY` (or
   `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
   `Permissions-Policy: geolocation=(self), camera=(), microphone=()` and HSTS (SSL/TLS, Edge Certificates). No code
   change; costs nothing on the free plan. Needs the owner's Cloudflare account.
3. **Leave as is**: acceptable for now because nothing on the site is secret and there is no third-party script.
   The real protection is escaping and the link scheme rule, both tested on every deploy.

Recommendation: option 2 for HSTS, framing, nosniff and referrer (owner, O1), and option 1 or 2 for CSP after the
build hashes the inline scripts (G1).

## 4. Findings and open items

| # | Finding | Status |
|---|---|---|
| F1 | CDL school websites and the registry link were put into `href` escaped but not scheme-checked; a hostile release made `javascript:` links on 72 pages | fixed 2026-12-18 (commit 812aa8c) |
| F2 | The one-shot job in `weekly-data.yml` inherited `contents: write` and `actions: write` it never uses | fixed 2026-12-18 (b69de4a): `permissions: contents: read` on that job |
| F3 | The About page's source list put `meta.json` source URLs into `href` without a scheme check | fixed 2026-12-18: https only, else the name without a link |
| F4 | Watchlist import copied any object with an integer `d` as a snapshot (arbitrary keys and text into localStorage; shown escaped, so no script) | fixed 2026-12-18: `snapFromFile()` keeps `snapOf()` fields only |
| G1 | No CSP, no framing protection (GitHub Pages cannot send headers) | open: build hashes for inline scripts, then meta CSP or a Cloudflare header (section 3) |
| G2 | The html-sink rule only reads template literals as written: a data string copied into a variable first, or HTML built in one module and inserted in another, is not seen | open, by design: read new `innerHTML` code by hand; prefer `textContent` and DOM building for data |
| G3 | `actions/*` are pinned to major tags, not commit SHAs | optional: GitHub's own actions; pin to SHAs (with Dependabot for updates) if the owner wants the strictest setting |
| G4 | `tests/package.json` has a caret range and no lockfile (local browser tests only, never in CI) | optional: commit a lockfile |
| O1 | Confirm HTTPS is enforced and HSTS is sent (GitHub Pages "Enforce HTTPS", or Cloudflare "Always Use HTTPS" plus HSTS if proxied); add the headers in section 3 | owner |
| O2 | Turn on DNSSEC in Cloudflare (and add the DS record at the registrar if it is not Cloudflare); add CAA records for the CAs in use (GitHub Pages certificates come from Let's Encrypt; Cloudflare edge certificates from Let's Encrypt, Google Trust Services and others, see Cloudflare's CAA docs) | owner |
| O3 | Two-factor on the registrar, Cloudflare and GitHub accounts; verified domain for GitHub Pages in the org settings; `DATA_DISPATCH_TOKEN` is already fine-grained, owned by the org and limited to `dotdecoded-data` (CLAUDE.md "Secrets"): keep its expiry and regenerate it before it lapses | owner |

## 5. Test roadmap (what to run, when)

| When | What | How |
|---|---|---|
| Every deploy | Offline check on the assembled site (non blocking for now) | `deploy.yml` step "Security check (report)" |
| Every change | Unit tests, including the check's own rules and the watchlist import | `for t in scripts/tests/*.test.mjs; do node "$t"; done` |
| Every change that writes HTML from data | Read the html-sink output; a new warning is either fixed with `esc()` or read and added to `REVIEWED` with the reason | `node scripts/security-check.mjs <site>` |
| Before a release that changes the data build | Hostile-data build: put `<script>`, `"><img src=x onerror=alert(1)>` and `javascript:alert(1)` into a few names and URLs of a copy of a release, build, and run the check (it must find no handler or bad scheme), then load a page | scratch build ("Local preview" in CLAUDE.md) |
| Monthly, or after a DNS or hosting change | Live headers and redirect, DNSSEC and CAA | `--live`, `dig DS`, `dig CAA`, from a network without a DNS filter |
| Every 6 months | Rotate `DATA_DISPATCH_TOKEN` (and `SODA_APP_TOKEN` if exposed); review who has write access to both repos | owner, `gh secret set DATA_DISPATCH_TOKEN` |
| If something looks wrong live | Roll back: redeploy the previous data release (deploy uses the newest `data-*`: unpublish the bad one) or revert the commit; then find the cause | `gh workflow run deploy.yml` |

Once the check has run clean on a few deploys, make the deploy step blocking (drop `continue-on-error`), so an
error stops a deploy before it goes live.
