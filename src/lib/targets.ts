import * as store from './db';
import type { Goal, TargetPeriod } from './types';

/** The target period in effect on a date: the latest one starting on or before it. */
export function targetFor(periods: TargetPeriod[], date: string): TargetPeriod | undefined {
  return [...periods].filter((p) => p.from <= date).sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : b.updatedAt - a.updatedAt))[0];
}

export async function allTargets(): Promise<TargetPeriod[]> {
  return (await store.all('targets')).sort((a, b) => a.from.localeCompare(b.from));
}

/** Set targets from a chosen date. Replaces a period that starts on the same date. */
export async function setTargets(from: string, t: { goal: Goal; kcal?: number; protein?: number; carbs?: number; fat?: number; fibre?: number }) {
  const existing = (await allTargets()).find((p) => p.from === from);
  const period: TargetPeriod = { id: existing?.id ?? store.uid(), from, ...t, updatedAt: Date.now() };
  await store.put('targets', period);
  return period;
}

export const GOAL_LABEL: Record<Goal, string> = { maintain: 'Maintenance', gain: 'Muscle gain', lose: 'Fat loss' };
