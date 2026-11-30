// Admin texts stay complete: every audit action the API writes has a label in
// Admin → Protokoll (de/en/pl), and the dispatch page translates every
// assignment-history action and matching problem the API can return.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

/** Source split into the de / en / pl blocks of a defineMessages module */
const languageBlocks = (src) => {
  const de = src.indexOf('const de');
  const en = src.indexOf('const en');
  const pl = src.indexOf('const pl');
  assert.ok(de >= 0 && en > de && pl > en, 'module has de, en and pl blocks');
  return { de: src.slice(de, en), en: src.slice(en, pl), pl: src.slice(pl) };
};

/** Keys of `  name: { … }` inside one language block */
const keysOf = (block, name) => {
  const start = block.indexOf(`  ${name}: {`);
  assert.ok(start >= 0, `block has "${name}"`);
  const end = block.indexOf('\n  }', start);
  return new Set([...block.slice(start, end).matchAll(/^\s{4}'?([A-Za-z0-9_.-]+)'?:/gm)].map((m) => m[1]));
};

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith('.js') ? [full] : [];
  });

test('every literal audit action written by the API has a label in de/en/pl', () => {
  const actions = new Set();
  for (const file of walk(path.join(root, 'server/src'))) {
    const src = readFileSync(file, 'utf8');
    if (!src.includes('recordAudit') && !src.includes('AuditLog')) continue;
    // action: "x.y" / action: cond ? "a.b" : "c.d"
    for (const m of src.matchAll(/action:\s*([^,}\n]+)/g)) {
      for (const lit of m[1].matchAll(/"([a-z][a-z_-]*(?:\.[a-z_-]+)+)"/g)) actions.add(lit[1]);
    }
  }
  assert.ok(actions.size > 30, `found ${actions.size} audit actions`);
  const blocks = languageBlocks(read('app/admin/protokoll/_messages.ts'));
  for (const [lang, block] of Object.entries(blocks)) {
    const labels = keysOf(block, 'actions');
    const missing = [...actions].filter((a) => !labels.has(a));
    assert.deepEqual(missing, [], `${lang}: audit actions without label`);
  }
});

test('templated audit actions (offers, complaints, reviews, payouts) are labelled too', () => {
  const dynamic = [
    'booking.worker.offer_declined',
    'booking.worker.offer_expired',
    'booking.worker.offer_withdrawn',
    'booking.worker.emergency',
    'booking.worker.removed',
    'booking.notes.updated',
    'worker.document.approved',
    'worker.document.rejected',
    'worker.approved',
    'worker.rejected',
    'complaint.resolved',
    'complaint.rejected',
    'complaint.action.refund',
    'complaint.action.voucher',
    'complaint.action.reclean',
    'complaint.worker_suspend',
    'complaint.worker_block',
    'review.dispute_approved',
    'review.dispute_rejected',
    'payout.on_hold',
    'payout.pending',
    'series.pause',
    'series.resume',
    'series.end',
  ];
  for (const [lang, block] of Object.entries(languageBlocks(read('app/admin/protokoll/_messages.ts')))) {
    const labels = keysOf(block, 'actions');
    assert.deepEqual(dynamic.filter((a) => !labels.has(a)), [], `${lang}: templated audit actions without label`);
  }
});

test('dispatch page translates every assignment-history action and matching problem', () => {
  const model = read('server/src/models/booking.model.js');
  const enumBlock = model.slice(model.indexOf('"assigned", "notified"'), model.indexOf('required: true', model.indexOf('"assigned", "notified"')));
  const historyActions = [...enumBlock.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(historyActions.includes('offer_withdrawn'), 'history enum parsed');

  const matching = read('server/src/services/matching.service.js');
  const labels = matching.slice(matching.indexOf('export const PROBLEM_LABELS'), matching.indexOf('};', matching.indexOf('export const PROBLEM_LABELS')));
  const problems = [...labels.matchAll(/^\s+([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(problems.includes('documents'), 'problem labels parsed');

  const src = read('app/admin/_dispatch-messages.ts');
  // en and pl start with `...de` / `...en`, so each language block must list the keys itself
  for (const [lang, block] of Object.entries(languageBlocks(src))) {
    const h = keysOf(block, 'historyActions');
    const p = keysOf(block, 'problems');
    assert.deepEqual(historyActions.filter((a) => !h.has(a)), [], `${lang}: history actions without label`);
    assert.deepEqual(problems.filter((a) => !p.has(a)), [], `${lang}: problems without label`);
  }
});

test('dispatch page formats dates in the app language, not the browser locale', () => {
  const page = read('app/admin/disposition/page.tsx');
  assert.equal(/toLocale(?:Date)?String\(undefined/.test(page), false, 'no browser-locale date formatting');
  assert.ok(page.includes("data?.booking.status === 'confirmed'"), 'actions only for confirmed bookings');
});
