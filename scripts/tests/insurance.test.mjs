// Tests for scripts/insurance.mjs and assets/js/datalayout-insurance.js. No network.
// Run: node scripts/tests/insurance.test.mjs
import assert from 'node:assert/strict';
import { fetchInsurance, insuranceIndex, buildInsurance, insTypeOf, insReasonOf, monthsBefore } from '../insurance.mjs';
import { insurancePath, insuranceFileText, insuranceFromFile, packInsurance, INS_SHOW } from '../../assets/js/datalayout-insurance.js';

assert.equal(insTypeOf('1'), 0);
assert.equal(insTypeOf('', 'BIPD CANCELLATION'), 0);
assert.equal(insTypeOf('', 'SURETY CANCELLATION'), 2);
assert.equal(insTypeOf('4', 'TRUST FUND'), 3);
assert.equal(insTypeOf('', ''), 4);
assert.equal(insReasonOf('CANCEL'), 0);
assert.equal(insReasonOf('TERM/CANCL'), 0);
assert.equal(insReasonOf('TERM/REPL'), 1);
assert.equal(insReasonOf('NAMECHG'), 2);
assert.equal(insReasonOf(undefined), 3);
assert.equal(monthsBefore('20261216'), '20241216');
assert.equal(monthsBefore('20280229'), '20260228');

// Fake Socrata: applies the row map like build-data's soda() does.
const cur = [
  { docket_number: 'MC0100', usdot_number: '100', ins_type_code: '1', ins_class_code: 'P', max_cov_amount: '1000000.00', effective_date: '20250301', insurance_company_name: 'Zeta  Insurance Co' },
  { docket_number: 'MC0100', usdot_number: '100', ins_type_code: '2', ins_class_code: 'P', max_cov_amount: '100000.00', effective_date: '20250301', insurance_company_name: 'Alpha Mutual' },
  { docket_number: 'MC-0300', usdot_number: '', ins_type_code: '1', ins_class_code: 'E', max_cov_amount: '4000000.00', effective_date: '20240101', insurance_company_name: 'Alpha Mutual' },
  { docket_number: '', usdot_number: '', ins_type_code: '1', max_cov_amount: '1', effective_date: '20240101', insurance_company_name: 'X' }, // no key: dropped
];
cur.push({ ...cur[0] }); // the files list some filings twice, word for word: one filing
const hist = [];
const ev = (dot, docket, reason, end, extra = {}) => hist.push({ docket_number: docket, usdot_number: String(dot), filing_status_reason: reason, ins_type_code: '1', ins_type_desc: 'BIPD', ins_class_code: 'P', max_cov_amount: '750000.00', effective_date: '20240101', cancl_effective_date: end, insurance_company_name: 'Beta Casualty', ...extra });
for (let i = 1; i <= 8; i++) ev(100, 'MC100', i % 2 ? 'CANCEL' : 'TERM/REPL', `202503${String(i).padStart(2, '0')}`);
ev(100, 'MC100', 'CANCEL', '20270105'); // announced, after the data date
ev(100, 'MC100', 'NAMECHG', '20241210'); // before the 24 months: dropped by buildInsurance
ev(100, 'MC100', 'CANCEL', '20241101'); // before the fetched window: dropped by fetchInsurance
ev(200, 'MC200', 'CANCEL', '20260101', { ins_type_code: '', ins_type_desc: 'SURETY CANCELLATION' });
const fake = (rowsById) => async (id, params, label, map) => rowsById[id].map(map).filter((x) => x != null);
const rows = { '6w58-hmdi': cur, '8smm-x75n': hist };
const got = await fetchInsurance(fake(rows), '20241201');
const shuffled = await fetchInsurance(fake({ '6w58-hmdi': [...cur].reverse(), '8smm-x75n': [...hist].reverse() }), '20241201');
assert.deepEqual(got, shuffled, 'output does not depend on row order');
assert.deepEqual(got.insurers, ['Alpha Mutual', 'Beta Casualty', 'Zeta Insurance Co']);
assert.equal(got.cur.length, 3);
assert.equal(got.hist.length, 11);
assert.deepEqual(got.dropped, { cur: 1, hist: 0 });

const index = insuranceIndex(got);
const asOf = '20261216', since = monthsBefore(asOf);
const r100 = buildInsurance(index, 100, ['MC100', 'MC300'], asOf, since);
assert.deepEqual(r100.dockets.map((d) => d.docket), ['MC100', 'MC300'], 'auth order; MC300 matched by docket (no USDOT on the row)');
const d = r100.dockets[0];
assert.deepEqual(d.cur.map((p) => p.type), ['liability', 'cargo']);
assert.equal(d.cur[0].insurer, 'Zeta Insurance Co');
assert.equal(d.cur[0].amount, 1000000);
assert.equal(d.ev[0].end, '20270105', 'announced end first');
assert.equal(d.ev.length, 1 + INS_SHOW);
assert.equal(d.ev[1].end, '20250308', 'then newest first');
assert.deepEqual(d.counts, { cancel: 4, replaced: 4 }, 'counts: every past event in the 24 months, listed or not');
assert.equal(r100.dockets[1].cur[0].excess, true);
assert.equal(buildInsurance(index, 300, [], asOf, since), null, 'docket rows only join through the carrier\'s dockets');
assert.equal(buildInsurance(index, 999, ['MC999'], asOf, since), null);
const r200 = buildInsurance(index, 200, [], asOf, since);
assert.equal(r200.dockets[0].ev[0].type, 'bond');
assert.equal(r200.dockets[0].cur.length, 0);

// Packed file: same bytes whatever the entry order; round trip; old meta has no path.
const head = { asOf, since, src: { insurance: { id: '6w58-hmdi', updated: '2026-12-16' } } };
const text = insuranceFileText([[200, packInsurance(r200)], [100, packInsurance(r100)]], head);
assert.equal(text, insuranceFileText(new Map([[100, packInsurance(r100)], [200, packInsurance(r200)]]), head));
const file = JSON.parse(text);
assert.deepEqual(file.ins, ['Alpha Mutual', 'Beta Casualty', 'Zeta Insurance Co'], 'only the insurers the file uses, sorted');
const back = insuranceFromFile(file, 100);
assert.equal(back.asOf, asOf);
assert.equal(back.since, since);
const norm = (r) => r.dockets.map((x) => ({ ...x, counts: Object.fromEntries(Object.entries(x.counts).filter(([, v]) => v)) }));
assert.deepEqual(norm(back), norm(r100));
assert.deepEqual(insuranceFromFile(file, 12345).dockets, []);
assert.equal(insuranceFromFile({ v: 9, c: {} }, 1), null, 'unknown file version');
assert.equal(insurancePath(123456, { layout: 2, carrierShards: 10, mcShards: 20 }), null, 'release without insurance files');
assert.equal(insurancePath(123456, { layout: 2, insShards: 7 }), `data/insurance/${String(123456 % 7).padStart(2, '0')}.json`);
assert.equal(insurancePath(123456, { layout: 2, insShards: 1500 }), `data/insurance/${String(123456 % 1500).padStart(4, '0')}.json`);

// Authority grant dates ride along on dockets that already have a filing (older global parts have none).
{
  const withGrants = { ...got, grants: [['MC100', 100, 3, '20150302'], ['MC100', 100, 0, '20190101'], ['MC100', 555, 3, '20100101'], ['MC999', 999, 3, '20200101'], ['MC200', 0, 'Some New Type', '20220101']] };
  const ix2 = insuranceIndex(withGrants);
  const g100 = buildInsurance(ix2, 100, ['MC100', 'MC300'], asOf, since);
  assert.deepEqual(g100.dockets[0].granted, [
    { type: 'Motor Carrier of Property (Except Household Goods)', date: '20190101' },
    { type: 'Broker of Property (Except Household Goods)', date: '20150302' },
  ], 'own USDOT only, in MOTUS_TYPES order');
  assert.equal(g100.dockets[1].granted, undefined);
  assert.equal(buildInsurance(ix2, 999, ['MC999'], asOf, since), null, 'a grant alone makes no record');
  const g200 = buildInsurance(ix2, 200, [], asOf, since);
  assert.deepEqual(g200.dockets[0].granted, [{ type: 'Some New Type', date: '20220101' }], 'a row without USDOT joins by docket; unknown types keep their text');
  const t2 = JSON.parse(insuranceFileText([[100, packInsurance(g100)], [200, packInsurance(g200)]], head));
  assert.deepEqual(norm(insuranceFromFile(t2, 100)), norm(g100), 'grants survive the round trip');
  assert.deepEqual(norm(insuranceFromFile(t2, 200)), norm(g200));
  assert.equal(JSON.stringify(t2.c['100'][0][4]), '[[0,20190101],[3,20150302]]');
  assert.deepEqual(buildInsurance(index, 100, ['MC100', 'MC300'], asOf, since), r100, 'no grants without the rows');
  // Since 2026-12-18: the latest date active again (grant or reinstatement) rides along, and the head says so.
  const withAgain = { ...got, grants: [['MC100', 100, 0, '20190101', '20261031', 1], ['MC100', 100, 3, '20150302', '20200105', 0]] };
  const g3 = buildInsurance(insuranceIndex(withAgain), 100, ['MC100', 'MC300'], asOf, since);
  assert.deepEqual(g3.dockets[0].granted, [
    { type: 'Motor Carrier of Property (Except Household Goods)', date: '20190101', again: '20261031', reinstated: true },
    { type: 'Broker of Property (Except Household Goods)', date: '20150302', again: '20200105', reinstated: false },
  ]);
  const t3 = JSON.parse(insuranceFileText([[100, packInsurance(g3)]], { ...head, re: 1 }));
  assert.equal(t3.re, 1);
  assert.equal(JSON.stringify(t3.c['100'][0][4]), '[[0,20190101,20261031,1],[3,20150302,20200105,0]]');
  const back3 = insuranceFromFile(t3, 100);
  assert.equal(back3.re, 1);
  assert.deepEqual(norm(back3), norm(g3), 'reinstatements survive the round trip');
  assert.equal(insuranceFromFile(t2, 100).re, undefined, 'a file without the head flag');
}

console.log('insurance tests ok');
