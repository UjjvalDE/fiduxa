// Setup checklist of the cleaner portal (GET /worker/me → checklist).
// Pure helpers (no React, no path aliases) so they can be unit-tested.

export type SetupChecklistFlags = {
  emailVerified: boolean;
  profileComplete: boolean;
  bankDetailsComplete: boolean;
  /** All required verification documents checked by the office */
  documentsVerified?: boolean;
};

export type SetupStepKey = 'email' | 'profile' | 'bank' | 'documents';

export type SetupStep = { key: SetupStepKey; done: boolean; href: string };

/** Every step the checklist shows, in order – one per checklist flag */
export const setupSteps = (c: SetupChecklistFlags): SetupStep[] => [
  { key: 'email', done: c.emailVerified, href: '/worker/einrichtung' },
  { key: 'profile', done: c.profileComplete, href: '/worker/einrichtung' },
  { key: 'bank', done: c.bankDetailsComplete, href: '/worker/einrichtung' },
  // Older API answers without the flag: don't block on an unknown value
  { key: 'documents', done: c.documentsVerified ?? true, href: '/worker/dokumente' },
];

export const openSetupSteps = (c: SetupChecklistFlags) => setupSteps(c).filter((s) => !s.done);

export const isSetupComplete = (c: SetupChecklistFlags) => openSetupSteps(c).length === 0;

/** Where the "setup incomplete" notice should lead: straight to the documents page if that's all that's left */
export const setupNoticeHref = (c: SetupChecklistFlags) => {
  const open = openSetupSteps(c);
  return open.length > 0 && open.every((s) => s.href === open[0].href) ? open[0].href : '/worker/einrichtung';
};
