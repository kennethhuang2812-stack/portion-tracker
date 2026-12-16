import { useState } from 'react';
import * as store from '../lib/db';
import { addDays, dateRange, shortDate, today } from '../lib/dates';
import { fmt, parseNum } from '../lib/nutrients';
import { dailyWeights, dataGaps, intakeAverage, rollingAverage, summariseDays, weeklyRows, type DailyWeight, type DaySummary, type RollingPoint } from '../lib/progress';
import { allTargets } from '../lib/targets';
import type { WeighIn } from '../lib/types';
import { Field, Icon, NumInput, useEnergy, useLive, useToast } from './core';
import { TrainingCard } from './training';

const PERIODS = [4, 8, 12, 26];

export function Progress() {
  const [weeks, setWeeks] = useState(8);
  const end = today();
  const start = addDays(end, -(weeks * 7 - 1));
  const [d] = useLive(async () => {
    const [entries, days, targets, weighins] = await Promise.all([
      store.entriesBetween(start, end), store.all('days'), allTargets(), store.all('weighins'),
    ]);
    return { entries, days, targets, weighins };
  }, [start, end], { entries: [], days: [], targets: [], weighins: [] as WeighIn[] });
  const e = useEnergy();

  const daily = dailyWeights(d.weighins);
  const rolling = rollingAverage(daily);
  const days = summariseDays(start, end, d.entries, d.days, d.targets);
  const last7 = intakeAverage(days.slice(-7));
  const all = intakeAverage(days);
  const rows = weeklyRows(start, end, days, daily, rolling).reverse();
  const gaps = dataGaps(daily.filter((x) => x.date >= addDays(end, -13)), rolling.filter((x) => x.date >= addDays(end, -13)), last7, 7);
  const inPeriod = rolling.filter((r) => r.date >= start);
  const firstR = inPeriod[0];
  const lastR = inPeriod.at(-1);
  const rate = firstR && lastR && lastR.date !== firstR.date
    ? ((lastR.avg - firstR.avg) / ((new Date(lastR.date).getTime() - new Date(firstR.date).getTime()) / 86400000)) * 7 : undefined;

  // Check-in uses the last 3 weeks only, whatever period is shown.
  const recent = rolling.filter((r) => r.date >= addDays(end, -20));
  const rate3 = recent.length > 1 && recent[0].date !== recent.at(-1)!.date
    ? ((recent.at(-1)!.avg - recent[0].avg) / ((new Date(recent.at(-1)!.date).getTime() - new Date(recent[0].date).getTime()) / 86400000)) * 7 : undefined;

  return (
    <div className="screen no-actions">
      <h1 style={{ margin: '6px 0 12px' }}>Progress</h1>
      <WeighInCard weighins={d.weighins} />

      <div className="chips" style={{ marginTop: 4 }}>
        {PERIODS.map((w) => <button key={w} className="chip" aria-pressed={weeks === w} onClick={() => setWeeks(w)}>{w} weeks</button>)}
      </div>

      <section className="card" aria-label="Weight trend">
        <div className="row between"><h2>Weight</h2>{lastR && <span className="bold num">{fmt(lastR.avg, 1)} kg avg</span>}</div>
        <WeightChart start={start} end={end} daily={daily.filter((x) => x.date >= start)} rolling={inPeriod} />
        <div className="legend">
          <span><i style={{ background: 'var(--muted)', height: 8, width: 8, borderRadius: 4 }} />Daily weigh-in</span>
          <span><i style={{ background: 'var(--accent)' }} />7-day rolling average</span>
        </div>
        {rate !== undefined && <p className="small" style={{ marginBottom: 0 }}>7-day average changed <b>{rate >= 0 ? '+' : ''}{fmt(rate, 2)} kg/week</b> over this period ({fmt(lastR!.avg - firstR!.avg, 1)} kg).</p>}
      </section>

      <div className="stats">
        <div className="stat"><div className="l">Avg energy · last 7 days</div><div className="v num">{last7.kcal !== undefined ? e.num(last7.kcal) : '—'}</div><div className="tiny muted">{last7.kcalDays} complete day{last7.kcalDays === 1 ? '' : 's'}</div></div>
        <div className="stat"><div className="l">Avg protein · last 7 days</div><div className="v num" style={{ color: 'var(--protein)' }}>{last7.protein !== undefined ? `${fmt(last7.protein)} g` : '—'}</div><div className="tiny muted">{last7.proteinDays} complete day{last7.proteinDays === 1 ? '' : 's'}</div></div>
        <div className="stat"><div className="l">Protein target hit · {weeks} wk</div><div className="v num">{all.proteinHitOf ? `${all.proteinHit}/${all.proteinHitOf}` : '—'}</div><div className="tiny muted">{all.proteinHitOf ? `${Math.round((all.proteinHit / all.proteinHitOf) * 100)}% of complete days` : 'needs complete days + target'}</div></div>
        <div className="stat"><div className="l">Days · {weeks} wk</div><div className="v num">{all.completeDays}</div><div className="tiny muted">complete · {all.partialDays} partial · {all.unloggedDays} unlogged</div></div>
      </div>

      <TrainingCard start={start} end={end} weightRate={rate3} />

      {gaps.length > 0 && (
        <div className="card">
          <h3>What’s missing for a clear trend</h3>
          <ul className="small" style={{ paddingLeft: 18, marginBottom: 0 }}>{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
      )}

      <section className="card" aria-label="Daily intake">
        <h2>Daily intake</h2>
        <IntakeChart days={days} />
        <div className="legend">
          <span><i style={{ background: 'var(--accent)', height: 8 }} />Complete day</span>
          <span><i style={{ background: 'var(--warn)', height: 8 }} />Partly logged (excluded)</span>
          <span><i style={{ background: 'var(--ink)', height: 2 }} />Target</span>
        </div>
        <div className="section-title">Last 28 days</div>
        <DayGrid days={days.slice(-28)} />
      </section>

      <section className="card" aria-label="Weekly summary">
        <h2>Week by week</h2>
        <p className="tiny muted">Intake averages use complete days only. Trend is the 7-day average at the week’s last weigh-in.</p>
        <div style={{ overflowX: 'auto' }}>
          <table className="weektable">
            <thead><tr><th>Week</th><th>Avg {e.unit}</th><th>Avg protein</th><th>Days</th><th>Protein hit</th><th>Trend</th><th>Δ</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.start}>
                  <td>{shortDate(r.start)}</td>
                  <td>{r.intake.kcal !== undefined ? e.num(r.intake.kcal) : '—'}</td>
                  <td>{r.intake.protein !== undefined ? `${fmt(r.intake.protein)} g` : '—'}</td>
                  <td>{r.intake.completeDays}/7{r.intake.partialDays ? <span className="muted"> +{r.intake.partialDays}p</span> : ''}</td>
                  <td>{r.intake.proteinHitOf ? `${r.intake.proteinHit}/${r.intake.proteinHitOf}` : '—'}</td>
                  <td>{r.trendEnd !== undefined ? fmt(r.trendEnd, 1) : '—'}</td>
                  <td>{r.trendChange !== undefined ? `${r.trendChange >= 0 ? '+' : ''}${fmt(r.trendChange, 2)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="info small">
        <b>About this trend.</b> The line is a plain seven-day rolling average of your own weigh-ins (needs 3+ weigh-ins in the window).
        It isn’t an energy-expenditure estimate or a coaching algorithm. Review it alongside your intake, then adjust targets yourself in Settings from the date you choose.
      </div>
    </div>
  );
}

function WeighInCard({ weighins }: { weighins: WeighIn[] }) {
  const [kg, setKg] = useState('');
  const [date, setDate] = useState(today());
  const toast = useToast();
  const recent = [...weighins].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 5);
  const v = parseNum(kg);
  return (
    <section className="card" aria-label="Log weigh-in">
      <h2>Weigh-in</h2>
      <div className="grid2" style={{ marginTop: 8 }}>
        <Field label="Weight (kg)"><NumInput value={kg} onChange={setKg} placeholder="kg" /></Field>
        <Field label="Date"><input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      <button className="btn primary block" style={{ marginTop: 10 }} disabled={!v || v < 20 || v > 400} onClick={async () => {
        await store.put('weighins', { id: store.uid(), date, kg: v!, createdAt: Date.now() });
        setKg(''); toast(`Saved ${fmt(v, 1)} kg`);
      }}>Save weigh-in</button>
      {recent.length > 0 && (
        <div style={{ marginTop: 10 }}>
          {recent.map((w) => (
            <div key={w.id} className="row between small" style={{ borderTop: '1px solid var(--line)', minHeight: 44 }}>
              <span>{shortDate(w.date)}</span><span className="num bold">{fmt(w.kg, 1)} kg</span>
              <button className="iconbtn" aria-label={`Delete weigh-in ${shortDate(w.date)}`} onClick={async () => {
                await store.del('weighins', w.id);
                toast('Weigh-in deleted', { label: 'Undo', run: () => store.put('weighins', w) });
              }}><Icon name="trash" /></button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const W = 340, H = 170, PADL = 34, PADR = 8, PADT = 10, PADB = 22;

function WeightChart({ start, end, daily, rolling }: { start: string; end: string; daily: DailyWeight[]; rolling: RollingPoint[] }) {
  if (!daily.length) return <p className="muted small">No weigh-ins in this period.</p>;
  const n = dateRange(start, end).length;
  const x = (date: string) => PADL + ((dateRange(start, date).length - 1) / Math.max(1, n - 1)) * (W - PADL - PADR);
  const vals = [...daily.map((d) => d.kg), ...rolling.map((r) => r.avg)];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { const m = (hi + lo) / 2; lo = m - 1; hi = m + 1; }
  lo = Math.floor(lo * 2) / 2 - 0.5; hi = Math.ceil(hi * 2) / 2 + 0.5;
  const y = (v: number) => PADT + (1 - (v - lo) / (hi - lo)) * (H - PADT - PADB);
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = rolling.map((r, i) => `${i ? 'L' : 'M'}${x(r.date).toFixed(1)},${y(r.avg).toFixed(1)}`).join('');
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight chart: ${daily.length} weigh-ins, latest ${fmt(daily.at(-1)!.kg, 1)} kg`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PADL} x2={W - PADR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
          <text x={PADL - 4} y={y(t) + 4} fontSize="10" textAnchor="end" fill="var(--muted)">{fmt(t, 1)}</text>
        </g>
      ))}
      <text x={PADL} y={H - 6} fontSize="10" fill="var(--muted)">{shortDate(start)}</text>
      <text x={W - PADR} y={H - 6} fontSize="10" textAnchor="end" fill="var(--muted)">{shortDate(end)}</text>
      {daily.map((d) => <circle key={d.date} cx={x(d.date)} cy={y(d.kg)} r={3} fill="var(--muted)" opacity={0.55} />)}
      {rolling.length > 1 && <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
      {rolling.length === 1 && <circle cx={x(rolling[0].date)} cy={y(rolling[0].avg)} r={4} fill="var(--accent)" />}
    </svg>
  );
}

function IntakeChart({ days }: { days: DaySummary[] }) {
  const e = useEnergy();
  const vals = days.flatMap((d) => [d.kcal ?? 0, d.kcalTarget ?? 0]);
  const hi = Math.max(500, ...vals) * 1.1;
  const bw = (W - PADL - PADR) / days.length;
  const y = (v: number) => PADT + (1 - v / hi) * (H - PADT - PADB);
  const tick = [0, hi / 2, hi].map((t) => Math.round(t / 100) * 100);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily energy intake chart">
      {tick.map((t) => (
        <g key={t}>
          <line x1={PADL} x2={W - PADR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
          <text x={PADL - 4} y={y(t) + 4} fontSize="10" textAnchor="end" fill="var(--muted)">{e.num(t)}</text>
        </g>
      ))}
      {days.map((d, i) => d.kcal !== undefined && d.state !== 'unlogged' && (
        <rect key={d.date} x={PADL + i * bw + bw * 0.15} width={Math.max(1, bw * 0.7)} y={y(d.kcal)} height={Math.max(0, y(0) - y(d.kcal))}
          fill={d.state === 'complete' ? 'var(--accent)' : 'var(--warn)'} opacity={d.state === 'complete' ? 0.9 : 0.45} rx={1.5} />
      ))}
      {days.map((d, i) => d.kcalTarget !== undefined && (
        <line key={'t' + d.date} x1={PADL + i * bw} x2={PADL + (i + 1) * bw} y1={y(d.kcalTarget)} y2={y(d.kcalTarget)} stroke="var(--ink)" strokeWidth={1.5} />
      ))}
      <text x={PADL} y={H - 6} fontSize="10" fill="var(--muted)">{shortDate(days[0].date)}</text>
      <text x={W - PADR} y={H - 6} fontSize="10" textAnchor="end" fill="var(--muted)">{shortDate(days.at(-1)!.date)}</text>
    </svg>
  );
}

function DayGrid({ days }: { days: DaySummary[] }) {
  return (
    <div className="days" role="list" aria-label="Logging status by day">
      {days.map((d) => (
        <div key={d.date} role="listitem" className={`day ${d.state}`} title={`${d.date}: ${d.state}`} aria-label={`${shortDate(d.date)} ${d.state}`}>
          {Number(d.date.slice(8))}
        </div>
      ))}
    </div>
  );
}
