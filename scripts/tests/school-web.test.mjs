// Tests for webUrl() in scripts/build-schools.mjs (the registry's Website column).  Run: node scripts/tests/school-web.test.mjs
import assert from 'node:assert/strict';
import { webUrl } from '../build-schools.mjs';

const ok = [
  ['https://www.160drivingacademy.com', 'https://www.160drivingacademy.com'],
  ['https://eclipse-dot.com/', 'https://eclipse-dot.com'],
  ['  HTTP://NAPIERTRUCK.COM  ', 'http://napiertruck.com'],
  ['https://MetroCDL.com/About-Us/', 'https://metrocdl.com/About-Us/'],
  ['www.example-trucking.com', 'https://www.example-trucking.com'],
  ['example-trucking.com/cdl#top', 'https://example-trucking.com/cdl'],
  ['https://www.mdt.mt.gov/jobs/eldt.aspx', 'https://www.mdt.mt.gov/jobs/eldt.aspx'],
  ['https://ce.mdc.edu/contentManagement.do?method=load&code=CM000014&utm_source=Google&gad_source=1&gclid=EAIa', 'https://ce.mdc.edu/contentManagement.do?method=load&code=CM000014'],
  ['https://www.kingdomslogisticsllc.com/?fbclid=IwY2', 'https://www.kingdomslogisticsllc.com'],
  ['https://www.facebook.com/abtruckdriving', 'https://www.facebook.com/abtruckdriving'],
  ['https://sites.google.com/view/a-cdl-academy/home', 'https://sites.google.com/view/a-cdl-academy/home'],
];
for (const [raw, want] of ok) assert.deepEqual(webUrl(raw), [want, null], raw);

const bad = [
  ['https://rgillmereldt@yahoo.com', 'email'],
  ['http://CDLSolutions@info.com', 'email'],
  ['jane@school.com', 'email'],
  ['N/A', 'placeholder'], ['none', 'placeholder'], ['www', 'placeholder'], ['-', 'placeholder'],
  ['http://localhost/school', 'no real host name'],
  ['http://192.168.0.1', 'IP address'],
  ['https://school.com:8080/', 'port'],
  ['ftp://school.com', 'not http(s)'],
  ['https://www.com', 'no real host name'],
  ['https://example.com', 'placeholder or mail host'],
  ['https://gmail.com', 'placeholder or mail host'],
  ['555-123-4567', 'phone'],
  ['https://school.com/call-555-123-4567', 'phone'],
  ['my school site', 'spaces'],
  [`https://school.com/${'a'.repeat(300)}`, 'too long'],
];
for (const [raw, why] of bad) assert.deepEqual(webUrl(raw), [null, why], raw);
assert.deepEqual(webUrl(''), [null, null]);
assert.deepEqual(webUrl(null), [null, null]);
console.log(`school-web: ${ok.length + bad.length + 2} cases passed`);
