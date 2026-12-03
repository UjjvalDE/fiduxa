'use client';

// GET /rewards/program (public) – shared by the account navigation, the
// referral landing and sign-up. Cached per page load.
import { useEffect, useState } from 'react';

import { api } from '@/lib/api';
import type { RewardsProgram } from '@/lib/types';

let cached: RewardsProgram | null = null;
let inflight: Promise<RewardsProgram | null> | null = null;

export function loadRewardsProgram(): Promise<RewardsProgram | null> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = api
      .get<{ program: RewardsProgram }>('/rewards/program', { retries: 1 })
      .then((res) => {
        cached = res.program;
        return cached;
      })
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** The programme rules, or null while loading / when unreachable */
export function useRewardsProgram(): RewardsProgram | null {
  const [program, setProgram] = useState<RewardsProgram | null>(cached);
  useEffect(() => {
    let alive = true;
    loadRewardsProgram().then((p) => alive && setProgram(p));
    return () => {
      alive = false;
    };
  }, []);
  return program;
}
