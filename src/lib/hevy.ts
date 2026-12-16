/**
 * Hevy link: reads the user's own workouts and body measurements from the Hevy API
 * (api.hevyapp.com, Hevy Pro). The API key is stored only on this device, sent only to
 * api.hevyapp.com, and never included in backups. Synced data is cached locally.
 */
import * as store from './db';
import { addDays, toLocalDate, weekStart } from './dates';

export const HEVY_KEY_META = 'hevyApiKey';
export const HEVY_CACHE_META = 'hevyCache';
const BASE = 'https://api.hevyapp.com';
/** How far back a sync reads workouts. */
export const SYNC_WEEKS = 26;

export interface HevySet { type: string; kg?: number; reps?: number }
export interface HevyExercise { title: string; templateId: string; sets: HevySet[] }
export interface HevyWorkout { id: string; title: string; date: string; start: string; end: string; exercises: HevyExercise[] }
export interface HevyMeasurement { date: string; weightKg?: number; waistCm?: number }
export interface HevyCache { syncedAt: string; workouts: HevyWorkout[]; measurements: HevyMeasurement[] }

export class HevyError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'offline' | 'rate' | 'other') { super(message); }
}

type Fetch = typeof fetch;

async function get<T>(key: string, path: string, f: Fetch): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new HevyError('You’re offline. Syncing Hevy needs a connection.', 'offline');
  let res: Response;
  try {
    res = await f(BASE + path, { headers: { 'api-key': key, accept: 'application/json' } });
  } catch {
    throw new HevyError('Couldn’t reach Hevy. Check your connection and try again.', 'offline');
  }
  if (res.status === 401 || res.status === 403) throw new HevyError('Hevy didn’t accept this API key. Copy it again from Hevy › Settings › Developer.', 'auth');
  if (res.status === 429) throw new HevyError('Hevy is rate-limiting requests. Try again in a minute.', 'rate');
  if (!res.ok) throw new HevyError(`Hevy returned an error (${res.status}).`, 'other');
  return res.json() as Promise<T>;
}

/** Cheap call used to check a key. */
export async function checkKey(key: string, f: Fetch = fetch): Promise<number> {
  const r = await get<{ workout_count: number }>(key, '/v1/workouts/count', f);
  return r.workout_count;
}

interface RawSet { type?: string; weight_kg?: number | null; reps?: number | null }
interface RawWorkout {
  id: string; title: string; start_time: string; end_time: string;
  exercises?: { title: string; exercise_template_id: string; sets?: RawSet[] }[];
}
interface RawMeasurement { date: string; weight_kg?: number | null; waist?: number | null }

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function toWorkout(w: RawWorkout): HevyWorkout {
  return {
    id: w.id, title: w.title, start: w.start_time, end: w.end_time,
    date: toLocalDate(new Date(w.start_time)),
    exercises: (w.exercises ?? []).map((e) => ({
      title: e.title, templateId: e.exercise_template_id,
      sets: (e.sets ?? []).map((s) => ({ type: s.type ?? 'normal', kg: num(s.weight_kg), reps: num(s.reps) })),
    })),
  };
}

/** Reads recent workouts (newest first, 10 per page) and all body measurements, then caches them. */
export async function sync(key: string, f: Fetch = fetch, now = new Date()): Promise<HevyCache> {
  const cutoff = addDays(toLocalDate(now), -SYNC_WEEKS * 7);
  const workouts: HevyWorkout[] = [];
  for (let page = 1; page <= 40; page++) {
    const r = await get<{ page_count: number; workouts: RawWorkout[] }>(key, `/v1/workouts?page=${page}&pageSize=10`, f);
    const list = (r.workouts ?? []).map(toWorkout);
    workouts.push(...list.filter((w) => w.date >= cutoff));
    if (page >= (r.page_count ?? 1) || !list.length || list.some((w) => w.date < cutoff)) break;
  }
  const measurements: HevyMeasurement[] = [];
  for (let page = 1; page <= 20; page++) {
    let r: { page_count: number; body_measurements: RawMeasurement[] };
    try {
      r = await get(key, `/v1/body_measurements?page=${page}&pageSize=10`, f);
    } catch (e) {
      // Measurements are optional: keep the workouts even if this endpoint fails.
      if (e instanceof HevyError && e.kind === 'auth') throw e;
      break;
    }
    for (const m of r.body_measurements ?? []) measurements.push({ date: m.date, weightKg: num(m.weight_kg), waistCm: num(m.waist) });
    if (page >= (r.page_count ?? 1) || !(r.body_measurements ?? []).length) break;
  }
  const cache: HevyCache = {
    syncedAt: now.toISOString(),
    workouts: workouts.sort((a, b) => a.start.localeCompare(b.start)),
    measurements: measurements.sort((a, b) => a.date.localeCompare(b.date)),
  };
  await store.setMeta(HEVY_CACHE_META, cache);
  return cache;
}

// ---------- analysis (pure) ----------

const working = (s: HevySet) => s.type !== 'warmup';
/** Assisted exercises record assistance, so a heavier number is easier — leave them out of load trends. */
const isAssisted = (title: string) => /assist/i.test(title);

export interface TrainingWeek { start: string; sessions: number; minutes: number; sets: number; volumeKg: number }

export function trainingWeeks(workouts: HevyWorkout[], from: string, to: string): TrainingWeek[] {
  const rows: TrainingWeek[] = [];
  for (let s = weekStart(from); s <= to; s = addDays(s, 7)) {
    const e = addDays(s, 6);
    const wk = workouts.filter((w) => w.date >= s && w.date <= e);
    let sets = 0, volumeKg = 0, minutes = 0;
    for (const w of wk) {
      minutes += Math.max(0, (new Date(w.end).getTime() - new Date(w.start).getTime()) / 60000);
      for (const x of w.exercises) for (const st of x.sets.filter(working)) {
        sets++;
        if (!isAssisted(x.title) && st.kg && st.reps) volumeKg += st.kg * st.reps;
      }
    }
    rows.push({ start: s, sessions: wk.length, minutes, sets, volumeKg });
  }
  return rows;
}

/** Estimated one-rep max (Epley). Only used to compare a lift with itself over time. */
export const e1rm = (kg: number, reps: number) => (reps <= 1 ? kg : kg * (1 + reps / 30));

export interface LiftPoint { date: string; e1rm: number; best: string }
export interface LiftTrend {
  title: string; templateId: string; sessions: number;
  latest: LiftPoint;
  /** latest session vs the most recent session at least 14 days before it */
  previous?: LiftPoint;
  changePct?: number;
}

export function liftTrends(workouts: HevyWorkout[], limit = 6): LiftTrend[] {
  const by = new Map<string, { title: string; points: LiftPoint[] }>();
  for (const w of workouts) {
    for (const x of w.exercises) {
      if (isAssisted(x.title)) continue;
      let best: { v: number; s: HevySet } | undefined;
      for (const s of x.sets.filter(working)) {
        if (!s.kg || !s.reps) continue;
        const v = e1rm(s.kg, s.reps);
        if (!best || v > best.v) best = { v, s };
      }
      if (!best) continue;
      const entry = by.get(x.templateId) ?? { title: x.title, points: [] };
      const prev = entry.points.find((p) => p.date === w.date);
      const point = { date: w.date, e1rm: best.v, best: `${round(best.s.kg!)} kg × ${best.s.reps}` };
      if (prev) { if (point.e1rm > prev.e1rm) Object.assign(prev, point); } else entry.points.push(point);
      by.set(x.templateId, entry);
    }
  }
  return [...by.entries()]
    .map(([templateId, { title, points }]) => {
      points.sort((a, b) => a.date.localeCompare(b.date));
      const latest = points.at(-1)!;
      const previous = points.filter((p) => p.date <= addDays(latest.date, -14)).at(-1);
      return {
        title, templateId, sessions: points.length, latest, previous,
        changePct: previous ? ((latest.e1rm - previous.e1rm) / previous.e1rm) * 100 : undefined,
      };
    })
    .sort((a, b) => b.sessions - a.sessions || b.latest.date.localeCompare(a.latest.date))
    .slice(0, limit);
}

export interface WaistTrend { latest: HevyMeasurement & { waistCm: number }; previous?: HevyMeasurement & { waistCm: number }; changeCm?: number }

/** Latest waist vs the most recent waist at least 14 days earlier. */
export function waistTrend(m: HevyMeasurement[]): WaistTrend | undefined {
  const w = m.filter((x): x is HevyMeasurement & { waistCm: number } => x.waistCm !== undefined).sort((a, b) => a.date.localeCompare(b.date));
  const latest = w.at(-1);
  if (!latest) return undefined;
  const previous = w.filter((x) => x.date <= addDays(latest.date, -14)).at(-1);
  return { latest, previous, changeCm: previous ? latest.waistCm - previous.waistCm : undefined };
}

export type Direction = 'down' | 'flat' | 'up';
export interface CheckIn { weight?: Direction; waist?: Direction; lifts?: Direction; rule?: string }

/**
 * Puts weight, waist and lifts side by side and names the matching line of Ken's own plan
 * ("After 2–3 consistent weeks"). It only reports; targets are still changed by hand in Settings.
 * weightRate: kg/week of the 7-day average. waistCm: change over 2+ weeks. liftPct: median % change.
 */
export function checkIn(weightRate?: number, waistCm?: number, liftPct?: number): CheckIn {
  const dir = (v: number | undefined, flat: number): Direction | undefined =>
    v === undefined ? undefined : v <= -flat ? 'down' : v >= flat ? 'up' : 'flat';
  const weight = dir(weightRate, 0.2);
  const waist = dir(waistCm, 1);
  const lifts = dir(liftPct, 2.5);
  let rule: string | undefined;
  if (weight === 'down' && lifts === 'down') rule = 'Weight falling and lifts slipping: check sleep, fatigue and badminton load. Trim optional work, and consider adding 150–200 kcal/day if recovery is suffering.';
  else if (waist === 'down' && lifts !== 'down') rule = 'Waist down and gym performance steady: keep portions the same, even if the scale has barely moved.';
  else if (weight === 'flat' && (waist === 'flat' || waist === undefined)) rule = waist === undefined
    ? 'Weight flat: log your waist in Hevy too. If weight and waist both stay flat, check logging consistency, then reduce intake by 150–200 kcal/day and reassess in two weeks.'
    : 'Weight and waist both flat: check logging consistency first, then reduce intake by 150–200 kcal/day and reassess in two weeks.';
  else if (weight === 'down' && lifts !== 'down') rule = 'Weight trending down and lifts holding: keep going as you are.';
  return { weight, waist, lifts, rule };
}

export function median(v: number[]): number | undefined {
  if (!v.length) return undefined;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const round = (v: number) => Math.round(v * 10) / 10;
