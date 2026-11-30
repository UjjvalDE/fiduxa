// Unit tests for the cleaner setup checklist (app/worker/_components/setup-steps.ts):
// the checklist, the "setup incomplete" notice and the nav badge must agree on
// which steps are open – including the document verification step.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isSetupComplete, openSetupSteps, setupNoticeHref, setupSteps } from '../../app/worker/_components/setup-steps.ts';

const all = { emailVerified: true, profileComplete: true, bankDetailsComplete: true, documentsVerified: true };

test('one checklist step per API flag, documents included', () => {
  assert.deepEqual(
    setupSteps(all).map((s) => s.key),
    ['email', 'profile', 'bank', 'documents']
  );
  assert.equal(isSetupComplete(all), true);
  assert.deepEqual(openSetupSteps(all), []);
});

test('unverified documents keep the setup open and are listed as the open step', () => {
  const c = { ...all, documentsVerified: false };
  assert.equal(isSetupComplete(c), false);
  assert.deepEqual(
    openSetupSteps(c).map((s) => s.key),
    ['documents']
  );
  // only documents missing → the notice leads straight to the documents page
  assert.equal(setupNoticeHref(c), '/worker/dokumente');
});

test('notice leads to the setup page when other steps are open', () => {
  assert.equal(setupNoticeHref({ ...all, bankDetailsComplete: false }), '/worker/einrichtung');
  assert.equal(setupNoticeHref({ ...all, bankDetailsComplete: false, documentsVerified: false }), '/worker/einrichtung');
  assert.deepEqual(
    openSetupSteps({ ...all, bankDetailsComplete: false, documentsVerified: false }).map((s) => s.key),
    ['bank', 'documents']
  );
});

test('older API answers without the documents flag do not block the setup', () => {
  const { documentsVerified: _omit, ...legacy } = all;
  assert.equal(isSetupComplete(legacy), true);
});
