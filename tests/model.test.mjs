// Model checks for Spend Decision Studio. Runs app.js in "card" mode with a stub DOM,
// then checks the seeded data and the decision logic. No dependencies: `node --test tests/*.test.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function load() {
  const el = { innerHTML: '' };
  const ctx = {
    window: {}, innerWidth: 1200, Math, Float64Array, Array, Object, String, JSON, Date,
    document: { body: { dataset: { card: '1' } }, querySelector: () => el },
    addEventListener() {}
  };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  return { S: ctx.__SDS, html: el.innerHTML };
}

const { S, html } = load();
const by = name => S.CH.find(c => c.name === name);

test('seeded data is deterministic', () => {
  const again = load().S;
  // compare as JSON: objects come from separate VM contexts
  assert.equal(JSON.stringify(S.CH.map(c => c.days)), JSON.stringify(again.CH.map(c => c.days)));
  assert.equal(JSON.stringify(S.scenario(S.CAP)), JSON.stringify(again.scenario(S.CAP)));
});

test('five channels, 90 days each', () => {
  assert.equal(S.CH.length, 5);
  for (const c of S.CH) assert.equal(c.days.length, 90);
});

test('channel metrics are internally consistent', () => {
  for (const c of S.CH) {
    const spend = c.days.reduce((a, d) => a + d.spend, 0);
    const orders = c.days.reduce((a, d) => a + d.orders, 0);
    assert.equal(c.spend, spend);
    assert.ok(Math.abs(c.repROAS - orders * c.aov / spend) < 1e-9, 'reported ROAS');
    assert.ok(Math.abs(c.incCust - orders * c.inc[1]) < 1e-9, 'incremental customers');
    assert.ok(Math.abs(c.cac - spend / c.incCust) < 1e-9, 'CAC');
    assert.ok(Math.abs(c.cm90 - (c.incCust * c.v90 - spend)) < 1e-6, 'contribution margin');
    assert.ok(c.incROAS < c.repROAS, 'incremental ROAS never exceeds reported (all lifts < 1)');
  }
});

test('forecast ranges are ordered P10 <= P50 <= P90', () => {
  for (const c of S.CH) for (const r of [c.cmBase, c.next, c.last]) assert.ok(r[0] <= r[1] && r[1] <= r[2]);
  const sc = S.scenario(S.CAP);
  assert.ok(sc.p10 <= sc.p50 && sc.p50 <= sc.p90);
});

test('recipient has the best median return on the next $1,000', () => {
  const best = Math.max(...S.CH.map(c => c.next[1]));
  assert.equal(S.R.next[1], best);
  assert.notEqual(S.R, S.D);
});

test('default shift respects both caps', () => {
  assert.equal(S.CAP % 500, 0);
  assert.ok(S.CAP <= S.D.s30 * 0.25 + 1e-6, 'donor cut <= 25%');
  assert.ok((S.R.s30 + S.CAP) / 30 <= S.R.maxWeekDaily * 1.15 + 1e-6, 'recipient within 15% of max observed week');
});

test('card artwork shows the P10–P90 range and no % positive claim', () => {
  const sc = S.scenario(S.CAP);
  const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
  assert.match(html, /P10–P90/);
  assert.ok(html.includes(fmt(sc.p10)) && html.includes(fmt(sc.p90)));
  assert.doesNotMatch(html, /positive/);
});

test('current story: reported and incremental rankings disagree', () => {
  const topRep = [...S.CH].sort((a, b) => b.repROAS - a.repROAS)[0];
  const topInc = [...S.CH].sort((a, b) => b.incROAS - a.incROAS)[0];
  assert.notEqual(topRep, topInc);
  assert.equal(by('Creator Partnerships'), S.R);
});
