import { describe, expect, it } from 'vitest';
import * as store from '../lib/db';
import { checkIn, checkKey, e1rm, HEVY_CACHE_META, HevyError, liftTrends, sync, toWorkout, trainingWeeks, waistTrend, type HevyCache } from '../lib/hevy';

const raw = (id: string, start: string, sets: { type?: string; weight_kg?: number; reps?: number }[], title = 'Bench Press (Barbell)', tpl = 'BENCH') => ({
  id, title: 'Push A', start_time: start, end_time: new Date(new Date(start).getTime() + 70 * 60000).toISOString(),
  exercises: [{ title, exercise_template_id: tpl, sets }],
});

function fakeFetch(routes: Record<string, unknown>, status = 200) {
  const calls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(url);
    expect((init?.headers as Record<string, string>)['api-key']).toBe('k');
    const path = url.replace('https://api.hevyapp.com', '');
    const body = routes[path];
    return { ok: status === 200 && body !== undefined, status: body === undefined ? 404 : status, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('hevy analysis', () => {
  it('drops warm-ups and assisted exercises from volume', () => {
    const w = [
      toWorkout(raw('a', '2026-12-14T08:00:00Z', [{ type: 'warmup', weight_kg: 40, reps: 10 }, { type: 'normal', weight_kg: 70, reps: 5 }])),
      toWorkout(raw('b', '2026-12-15T08:00:00Z', [{ type: 'normal', weight_kg: 50, reps: 8 }], 'Assisted Pull Up', 'APU')),
    ];
    const [wk] = trainingWeeks(w, '2026-12-14', '2026-12-20');
    expect(wk.sessions).toBe(2);
    expect(wk.sets).toBe(2);
    expect(wk.volumeKg).toBe(350);
    expect(Math.round(wk.minutes)).toBe(140);
  });

  it('compares the latest best set with the last session 2+ weeks earlier', () => {
    const w = [
      raw('1', '2026-11-30T08:00:00Z', [{ weight_kg: 70, reps: 5 }]),
      raw('2', '2026-12-07T08:00:00Z', [{ weight_kg: 70, reps: 6 }]),
      raw('3', '2026-12-14T08:00:00Z', [{ weight_kg: 72.5, reps: 6 }, { weight_kg: 70, reps: 8 }]),
    ].map(toWorkout);
    const [t] = liftTrends(w);
    expect(t.sessions).toBe(3);
    expect(t.latest.best).toBe('70 kg × 8');
    expect(t.previous?.date).toBe('2026-11-30');
    expect(t.changePct).toBeCloseTo(((e1rm(70, 8) - e1rm(70, 5)) / e1rm(70, 5)) * 100, 5);
  });

  it('waist trend needs a measurement 14+ days older', () => {
    expect(waistTrend([{ date: '2026-12-10', waistCm: 110 }])?.changeCm).toBeUndefined();
    expect(waistTrend([{ date: '2026-11-26', waistCm: 112 }, { date: '2026-12-01' }, { date: '2026-12-10', waistCm: 110.5 }])?.changeCm).toBeCloseTo(-1.5);
  });

  it('maps signals to the plan lines', () => {
    expect(checkIn(-0.5, -1.5, 1).rule).toMatch(/^Waist down/);
    expect(checkIn(0.05, 0, 0).rule).toMatch(/^Weight and waist both flat/);
    expect(checkIn(-0.8, undefined, -5).rule).toMatch(/^Weight falling and lifts slipping/);
    expect(checkIn(undefined, undefined, undefined).rule).toBeUndefined();
  });
});

describe('hevy sync', () => {
  it('reads pages until the cutoff and caches workouts and waist', async () => {
    const { f, calls } = fakeFetch({
      '/v1/workouts?page=1&pageSize=10': { page: 1, page_count: 3, workouts: [raw('n', '2026-12-14T08:00:00Z', [{ weight_kg: 70, reps: 5 }])] },
      '/v1/workouts?page=2&pageSize=10': { page: 2, page_count: 3, workouts: [raw('o', '2025-01-01T08:00:00Z', [{ weight_kg: 60, reps: 5 }])] },
      '/v1/body_measurements?page=1&pageSize=10': { page: 1, page_count: 1, body_measurements: [{ date: '2026-12-10', weight_kg: 113, waist: 110 }] },
    });
    const c = await sync('k', f, new Date('2026-12-16T00:00:00Z'));
    expect(c.workouts.map((w) => w.id)).toEqual(['n']);
    expect(c.measurements).toEqual([{ date: '2026-12-10', weightKg: 113, waistCm: 110 }]);
    expect(calls.some((u) => u.includes('page=3'))).toBe(false);
    expect((await store.getMeta<HevyCache>(HEVY_CACHE_META))?.workouts).toHaveLength(1);
  });

  it('reports a rejected key clearly', async () => {
    const { f } = fakeFetch({ '/v1/workouts/count': {} }, 401);
    await expect(checkKey('k', f)).rejects.toBeInstanceOf(HevyError);
    await expect(checkKey('k', f)).rejects.toMatchObject({ kind: 'auth' });
  });
});
