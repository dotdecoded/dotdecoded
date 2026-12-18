// Tests for the rules of scripts/security-check.mjs on small fixtures.  Run: node scripts/tests/security-check.test.mjs
import assert from 'node:assert/strict';
import { htmlFindings, workflowFindings, sinkFindings, schemeOf, rawDataField } from '../security-check.mjs';

const rules = (list, level) => list.filter((f) => !level || f.level === level).map((f) => f.rule).sort();

// Schemes as a browser reads them: entities, case, spaces and control characters.
assert.equal(schemeOf('javascript:alert(1)'), 'javascript');
assert.equal(schemeOf(' JaVaScRiPt:alert(1)'), 'javascript');
assert.equal(schemeOf('java\tscript:alert(1)'), 'javascript');
assert.equal(schemeOf('&#106;avascript&colon;alert(1)'), 'javascript');
assert.equal(schemeOf('&#x6A;avascript:alert(1)'), 'javascript');
assert.equal(schemeOf('/state/ga/'), '');
assert.equal(schemeOf('?st=GA&amp;r=safest'), '');
assert.equal(schemeOf('https://safer.fmcsa.dot.gov/'), 'https');

// HTML: a clean page has no errors.
const clean = `<!doctype html><html><head><link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E">
<script type="importmap">{"imports":{}}</script><script type="application/ld+json">{"a":"<b onclick=x>"}</script>
<script>try{var t=localStorage.getItem('dd-theme')}catch(e){}</script><script type="module" src="/assets/js/home.js?v=1"></script></head>
<body><a href="/state/ga/">Georgia</a> <a href="https://safer.fmcsa.dot.gov/" target="_blank" rel="noopener">SAFER</a>
<a href="mailto:x@example.com">Contact us</a> <img src="data:image/png;base64,AAAA" alt="">
<!-- <a href="javascript:bad()"> in a comment is not markup -->
<p>Text about onclick= in a sentence.</p><button type="button" data-on="x">Go</button></body></html>`;
const c = htmlFindings(clean, 'clean.html');
assert.deepEqual(rules(c, 'error'), [], JSON.stringify(c));
assert.deepEqual(rules(c, 'note'), ['inline-script']);

// HTML: each bad pattern is caught.
const bad = (html) => rules(htmlFindings(html, 'bad.html'), 'error');
assert.deepEqual(bad('<a href="#" onclick="go()">x</a>'), ['inline-handler']);
assert.deepEqual(bad('<img src=x ONERROR=alert(1)>'), ['inline-handler']);
assert.deepEqual(bad('<body onload="x()">'), ['inline-handler']);
assert.deepEqual(bad('<a href="javascript:alert(7)">school</a>'), ['bad-scheme']);
assert.deepEqual(bad('<a href="&#106;avascript:alert(7)">school</a>'), ['bad-scheme']);
assert.deepEqual(bad("<a href='vbscript:x'>a</a>"), ['bad-scheme']);
assert.deepEqual(bad('<a href="data:text/html,<script>alert(1)</script>">a</a>'), ['bad-scheme']);
assert.deepEqual(bad('<iframe src="data:text/html,x"></iframe>'), ['bad-scheme']);
assert.deepEqual(bad('<form action="javascript:x()"></form>'), ['bad-scheme']);
assert.deepEqual(bad('<a href="https://x.com" target="_blank">x</a>'), ['blank-no-noopener']);
assert.deepEqual(bad('<a href="https://x.com" target="_blank" rel="nofollow">x</a>'), ['blank-no-noopener']);
assert.deepEqual(bad('<a href="https://x.com" target="_blank" rel="nofollow noreferrer">x</a>'), []);
assert.deepEqual(bad('<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>'), ['external-resource']);
assert.deepEqual(bad('<script src="//cdn.example.com/x.js"></script>'), ['external-resource']);
assert.deepEqual(bad('<link rel="stylesheet" href="https://fonts.example.com/a.css">'), ['external-resource']);
assert.deepEqual(bad('<iframe src="https://example.com/"></iframe>'), ['external-resource']);
assert.deepEqual(bad('<link rel="canonical" href="https://dotdecoded.com/">'), []);
assert.deepEqual(bad('<meta http-equiv="refresh" content="0; url=https://evil.example/">'), ['refresh-offsite']);
assert.deepEqual(bad('<meta http-equiv="refresh" content="0; url=/state/ga/">'), []);
// Code inside a script body is not markup.
assert.deepEqual(bad('<script>el.innerHTML = \'<a href="javascript:x" onclick="y">\';</script>'), []);

// Workflows.
const wf = (y) => workflowFindings(y, 'w.yml');
const good = `name: ok
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: someone/tool@0123456789abcdef0123456789abcdef01234567
      - uses: ./local-action
      - name: Send
        env:
          TOKEN: \${{ secrets.DATA_DISPATCH_TOKEN }}
          GH_TOKEN: \${{ github.token }}
        run: |
          # echo $TOKEN in a comment prints nothing
          [ -z "$TOKEN" ] && echo "no token set" && exit 1
          curl -H "Authorization: Bearer $TOKEN" https://api.github.com/
          echo "Using data release $TAG"
`;
const g = wf(good);
assert.deepEqual(rules(g, 'error'), [], JSON.stringify(g));
assert.deepEqual(rules(g, 'warn'), []);
assert.deepEqual(rules(g, 'note'), ['tag-pinned-action']);

// No permissions anywhere, or on one job of two.
assert.deepEqual(rules(wf('on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: ls\n'), 'error'), ['no-permissions']);
assert.deepEqual(rules(wf('on: push\njobs:\n  a:\n    permissions:\n      contents: read\n    steps:\n      - run: ls\n  b:\n    steps:\n      - run: ls\n'), 'error'), ['no-permissions']);
assert.deepEqual(rules(wf('on: push\njobs:\n  a:\n    permissions:\n      contents: read\n    steps:\n      - run: ls\n'), 'error'), []);
// pull_request_target, inline or in a block.
assert.deepEqual(rules(wf('on: [push, pull_request_target]\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: ls\n'), 'error'), ['pull-request-target']);
assert.deepEqual(rules(wf('on:\n  pull_request_target:\n    types: [opened]\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: ls\n'), 'error'), ['pull-request-target']);
// Secrets printed: directly, through an env name, single-line run.
const sec = (run) => rules(wf(`on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - env:\n          TOKEN: \${{ secrets.T }}\n        run: |\n          ${run}\n`), 'error');
assert.deepEqual(sec('echo "token is $TOKEN"'), ['secret-echo']);
assert.deepEqual(sec('echo "token is ${TOKEN}" >> log.txt'), ['secret-echo']);
assert.deepEqual(sec('printf "%s" "$TOKEN"'), ['secret-echo']);
assert.deepEqual(sec('echo ${{ secrets.T }}'), ['secret-echo']);
assert.deepEqual(sec('curl -H "Authorization: Bearer $TOKEN" https://x'), []);
assert.deepEqual(rules(wf('on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: echo ${{ secrets.T }}\n'), 'error'), ['secret-echo']);
assert.deepEqual(rules(wf('on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: curl -H "x: ${{ secrets.T }}" https://x\n'), 'warn'), ['secret-inline']);
// An env value that only tests a secret (1 or 0) is not the secret.
assert.deepEqual(rules(wf("on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - env:\n          TOKEN_SET: ${{ secrets.T != '' && '1' || '0' }}\n        run: echo \"token set: $TOKEN_SET\"\n"), 'error'), []);
// set -x where secrets are around.
assert.deepEqual(rules(wf('on: push\npermissions: {}\nenv:\n  T: ${{ secrets.T }}\njobs:\n  a:\n    steps:\n      - run: |\n          set -ex\n          ls\n'), 'warn'), ['set-x']);
// Untrusted event text in a run line (script injection).
assert.deepEqual(rules(wf('on: issues\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: echo "${{ github.event.issue.title }}"\n'), 'error'), ['script-injection']);
assert.deepEqual(rules(wf('on: repository_dispatch\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: |\n          tag=${{ github.event.client_payload.tag }}\n'), 'error'), ['script-injection']);
// Third-party action on a tag; a docker image by tag.
assert.deepEqual(rules(wf('on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - uses: someone/tool@v2\n      - uses: docker://alpine:3\n'), 'warn'), ['unpinned-action', 'unpinned-action']);

// Browser HTML templates.
assert.equal(rawDataField('c.name'), true);
assert.equal(rawDataField('esc(c.name)'), false);
assert.equal(rawDataField('esc(nice(c.dba || c.name))'), false);
assert.equal(rawDataField('nice(c.name)'), true);
assert.equal(rawDataField('carrierName(c)'), false); // no field visible; carrierName's own output is checked where it is used
assert.equal(rawDataField("c.dba ? `` : ''"), false); // a condition is not written into the HTML
assert.equal(rawDataField("r.city && ''"), false);
assert.equal(rawDataField('int(r.pu)'), false);
assert.equal(rawDataField('highlight(nice(it.name), q)'), false); // a helper that escapes inside
assert.equal(rawDataField('x.web'), true);
assert.equal(rawDataField('c.dot'), false);
const sink = (js) => sinkFindings(js, 'a.js').filter((f) => f.level === 'warn').map((f) => f.text);
assert.deepEqual(sink('el.innerHTML = `<b>${c.name}</b>`;'), ['${c.name} not passed through esc()']);
assert.deepEqual(sink('el.innerHTML = `<b>${esc(c.name)}</b> ${int(c.pu)}`;'), []);
assert.deepEqual(sink('const row = (c) => `<li><a href="${c.url}">${esc(c.name)}</a></li>`;'), ['${c.url} not passed through esc()']);
assert.deepEqual(sink('el.innerHTML = list.map((x) => `<li>${x.city}</li>`).join("");'), ['${x.city} not passed through esc()']);
assert.deepEqual(sink('const s = `plain ${c.name} text`;'), []); // no tag: not HTML (document.title, track params)
assert.deepEqual(sink('// el.innerHTML = `<b>${c.name}</b>`\nconst re = /[`<]/g; const q = "`<b>${c.name}`";'), []);
assert.deepEqual(sink('box.insertAdjacentHTML("beforeend", `<p>${esc(r.text)}</p>`);'), []);

console.log('security-check rules: all tests passed');
