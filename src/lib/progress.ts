import { addDays, dateRange, weekStart } from './dates';
import { total } from './nutrients';
import { targetFor } from './targets';
import type { DayStatus, DiaryEntry, TargetPeriod, WeighIn } from './types';

export interface DailyWeight { date: string; kg: number; count: number }

/** One value per day: the mean of that day's weigh-ins. */
export function dailyWeights(weighins: WeighIn[]): DailyWeight[] {
  const by = new Map<string, number[]>();
  for (const w of weighins) by.set(w.date, [...(by.get(w.date) ?? []), w.kg]);
  return [...by.entries()]
    .map(([date, v]) => ({ date, kg: v.reduce((a, b) => a + b, 0) / v.length, count: v.length }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface RollingPoint { date: string; avg: number; n: number }

/**
 * Seven-day rolling average: for each day with a weigh-in, the mean of the daily weights
 * recorded in the 7 calendar days ending that day. `n` is how many weigh-in days it uses.
 * This is a plain moving average — not a model of energy balance or a coaching algorithm.
 */
export function rollingAverage(daily: DailyWeight[], window = 7, minPoints = 3): RollingPoint[] {
  const out: RollingPoint[] = [];
  for (const d of daily) {
    const start = addDays(d.date, -(window - 1));
    const inWin = daily.filter((x) => x.date >= start && x.date <= d.date);
    if (inWin.length >= minPoints) {
      out.push({ date: d.date, avg: inWin.reduce((a, b) => a + b.kg, 0) / inWin.length, n: inWin.length });
    }
  }
  return out;
}

export interface DaySummary {
  date: string;
  state: 'unlogged' | 'partial' | 'complete';
  kcal?: number;
  protein?: number;
  proteinComplete: boolean;
  kcalComplete: boolean;
  proteinTarget?: number;
  kcalTarget?: number;
}

export function summariseDays(from: string, to: string, entries: DiaryEntry[], days: DayStatus[], targets: TargetPeriod[]): DaySummary[] {
  const byDate = new Map<string, DiaryEntry[]>();
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const status = new Map(days.map((d) => [d.date, d.complete]));
  return dateRange(from, to).map((date) => {
    const list = byDate.get(date) ?? [];
    const t = total(list.map((e) => e.nutrients));
    const tgt = targetFor(targets, date);
    const state = status.get(date) ? 'complete' : list.length ? 'partial' : 'unlogged';
    return {
      date, state,
      kcal: list.length ? t.sum.kcal : undefined,
      protein: list.length ? t.sum.protein : undefined,
      proteinComplete: !t.missing.protein,
      kcalComplete: !t.missing.kcal,
      proteinTarget: tgt?.protein, kcalTarget: tgt?.kcal,
    };
  });
}

export interface IntakeAverage {
  completeDays: number;
  partialDays: number;
  unloggedDays: number;
  /** average over complete days whose calories are fully known */
  kcal?: number; kcalDays: number;
  protein?: number; proteinDays: number;
  /** protein target hits among complete days with a protein target and fully-known protein */
  proteinHit: number; proteinHitOf: number;
}

/**
 * Average intake over COMPLETE days only. Unlogged and partially logged days are counted
 * but contribute no values (no zeros) to the averages.
 */
export function intakeAverage(days: DaySummary[]): IntakeAverage {
  const complete = days.filter((d) => d.state === 'complete');
  const kc = complete.filter((d) => d.kcalComplete && d.kcal !== undefined);
  const pr = complete.filter((d) => d.proteinComplete && d.protein !== undefined);
  const withTarget = pr.filter((d) => d.proteinTarget !== undefined);
  return {
    completeDays: complete.length,
    partialDays: days.filter((d) => d.state === 'partial').length,
    unloggedDays: days.filter((d) => d.state === 'unlogged').length,
    kcal: kc.length ? kc.reduce((a, d) => a + d.kcal!, 0) / kc.length : undefined, kcalDays: kc.length,
    protein: pr.length ? pr.reduce((a, d) => a + d.protein!, 0) / pr.length : undefined, proteinDays: pr.length,
    proteinHit: withTarget.filter((d) => d.protein! >= d.proteinTarget!).length, proteinHitOf: withTarget.length,
  };
}

export interface WeekRow {
  start: string;
  end: string;
  intake: IntakeAverage;
  /** rolling average at the last weigh-in of the week */
  trendEnd?: number;
  /** change vs the previous week's trendEnd */
  trendChange?: number;
  weighIns: number;
}

export function weeklyRows(from: string, to: string, days: DaySummary[], daily: DailyWeight[], rolling: RollingPoint[]): WeekRow[] {
  const rows: WeekRow[] = [];
  let prevTrend: number | undefined;
  // include the trend at the end of the week before `from` for the first change value
  const before = rolling.filter((r) => r.date < weekStart(from)).at(-1);
  prevTrend = before?.avg;
  for (let s = weekStart(from); s <= to; s = addDays(s, 7)) {
    const e = addDays(s, 6);
    const wk = days.filter((d) => d.date >= s && d.date <= e);
    const r = rolling.filter((p) => p.date >= s && p.date <= e).at(-1);
    rows.push({
      start: s, end: e, intake: intakeAverage(wk),
      trendEnd: r?.avg,
      trendChange: r && prevTrend !== undefined ? r.avg - prevTrend : undefined,
      weighIns: daily.filter((d) => d.date >= s && d.date <= e).length,
    });
    if (r) prevTrend = r.avg;
  }
  return rows;
}

/** Plain-language list of what's missing for a meaningful trend review. */
export function dataGaps(daily: DailyWeight[], rolling: RollingPoint[], avg: IntakeAverage, periodDays: number): string[] {
  const gaps: string[] = [];
  if (daily.length === 0) gaps.push('No weigh-ins yet. Log your weight in kg (ideally each morning) to start a trend.');
  else if (rolling.length === 0) gaps.push(`Only ${daily.length} weigh-in day${daily.length === 1 ? '' : 's'} in a 7-day window — the 7-day average needs at least 3.`);
  else if (rolling.length < 2) gaps.push('Need 7-day averages on at least two dates to show a direction.');
  if (avg.completeDays === 0) {
    gaps.push(avg.partialDays
      ? `${avg.partialDays} day${avg.partialDays === 1 ? ' is' : 's are'} logged but not marked complete. Mark days complete on Today to include them in averages.`
      : `No logged days in the last ${periodDays} days.`);
  } else if (avg.completeDays < 4) {
    gaps.push(`Only ${avg.completeDays} complete day${avg.completeDays === 1 ? '' : 's'} in the last ${periodDays} days — averages from fewer than 4 days are noisy.`);
  }
  const unknownProtein = avg.completeDays - avg.proteinDays;
  if (unknownProtein > 0) gaps.push(`${unknownProtein} complete day${unknownProtein === 1 ? ' has' : 's have'} an entry with unknown protein, so ${unknownProtein === 1 ? 'it’s' : 'they’re'} left out of protein averages and target hits.`);
  if (avg.proteinDays > 0 && avg.proteinHitOf === 0) gaps.push('No protein target applied on these days, so target hits can’t be counted.');
  return gaps;
}
