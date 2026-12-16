import { useEffect, useState } from 'react';
import * as store from '../lib/db';
import { shortDate } from '../lib/dates';
import { checkIn, checkKey, HEVY_CACHE_META, HEVY_KEY_META, HevyError, liftTrends, median, sync, trainingWeeks, waistTrend, type Direction, type HevyCache } from '../lib/hevy';
import { fmt } from '../lib/nutrients';
import { Field, Sheet, useLive, useSheets, useToast } from './core';

const ARROW: Record<Direction, string> = { down: '↓ down', flat: '→ steady', up: '↑ up' };

/** Training section on Progress: workouts and waist from Hevy beside the weight trend. */
export function TrainingCard({ start, end, weightRate }: { start: string; end: string; weightRate?: number }) {
  const [key] = useLive(() => store.getMeta<string>(HEVY_KEY_META), [], undefined);
  const [cache] = useLive(() => store.getMeta<HevyCache>(HEVY_CACHE_META), [], undefined);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { push } = useSheets();

  const run = async () => {
    if (!key) return;
    setBusy(true);
    try { const c = await sync(key); toast(`Synced ${c.workouts.length} workout${c.workouts.length === 1 ? '' : 's'} from Hevy`); }
    catch (e) { toast(e instanceof HevyError ? e.message : 'Hevy sync failed'); }
    finally { setBusy(false); }
  };

  // Refresh automatically when the last sync is more than 6 hours old.
  useEffect(() => {
    if (key && (!cache || Date.now() - new Date(cache.syncedAt).getTime() > 6 * 3600_000) && navigator.onLine !== false) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cache?.syncedAt]);

  if (!key) {
    return (
      <section className="card" aria-label="Training">
        <h2>Training</h2>
        <p className="small muted">Connect Hevy to see your sessions, volume, main lifts and waist next to your weight and intake.</p>
        <button className="btn primary block" onClick={() => push(<HevyKeySheet />)}>Connect Hevy</button>
      </section>
    );
  }

  const workouts = (cache?.workouts ?? []).filter((w) => w.date >= start && w.date <= end);
  const weeks = trainingWeeks(workouts, start, end).reverse();
  const lifts = liftTrends(workouts);
  const waist = waistTrend(cache?.measurements ?? []);
  const liftPct = median(lifts.map((l) => l.changePct).filter((v): v is number => v !== undefined));
  const ci = checkIn(weightRate, waist?.changeCm, liftPct);
  const last4 = weeks.slice(0, 4);

  return (
    <>
      <section className="card" aria-label="Check-in">
        <h2>2-week check-in</h2>
        <div className="stats" style={{ marginTop: 8 }}>
          <div className="stat"><div className="l">Weight trend</div><div className="v">{ci.weight ? ARROW[ci.weight] : '—'}</div><div className="tiny muted">{weightRate !== undefined ? `${weightRate >= 0 ? '+' : ''}${fmt(weightRate, 2)} kg/week` : 'needs more weigh-ins'}</div></div>
          <div className="stat"><div className="l">Waist</div><div className="v">{ci.waist ? ARROW[ci.waist] : '—'}</div><div className="tiny muted">{waist?.changeCm !== undefined ? `${waist.changeCm >= 0 ? '+' : ''}${fmt(waist.changeCm, 1)} cm since ${shortDate(waist.previous!.date)}` : waist ? `${fmt(waist.latest.waistCm, 1)} cm · need one 2+ weeks older` : 'log waist weekly in Hevy'}</div></div>
          <div className="stat"><div className="l">Main lifts</div><div className="v">{ci.lifts ? ARROW[ci.lifts] : '—'}</div><div className="tiny muted">{liftPct !== undefined ? `median ${liftPct >= 0 ? '+' : ''}${fmt(liftPct, 1)}% vs 2+ weeks ago` : 'needs 2+ weeks of sessions'}</div></div>
        </div>
        {ci.rule
          ? <p className="small" style={{ marginBottom: 0 }}><b>Your plan says:</b> {ci.rule}</p>
          : <p className="small muted" style={{ marginBottom: 0 }}>Keep logging. After 2–3 consistent weeks this shows which line of your plan applies.</p>}
      </section>

      <section className="card" aria-label="Training">
        <div className="row between">
          <h2>Training</h2>
          <button className="btn" disabled={busy} onClick={run}>{busy ? 'Syncing…' : 'Sync Hevy'}</button>
        </div>
        <p className="tiny muted">{cache ? `From Hevy · synced ${new Date(cache.syncedAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not synced yet.'} Warm-up sets are left out.</p>

        {last4.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="weektable">
              <thead><tr><th>Week</th><th>Sessions</th><th>Avg min</th><th>Sets</th><th>Volume</th></tr></thead>
              <tbody>
                {last4.map((w) => (
                  <tr key={w.start}>
                    <td>{shortDate(w.start)}</td>
                    <td>{w.sessions}</td>
                    <td>{w.sessions ? fmt(w.minutes / w.sessions) : '—'}</td>
                    <td>{w.sets || '—'}</td>
                    <td>{w.volumeKg ? `${fmt(w.volumeKg / 1000, 1)} t` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="section-title">Main lifts</div>
        {lifts.length === 0 ? <p className="small muted">No weighted sets in this period yet.</p> : lifts.map((l) => (
          <div key={l.templateId} className="row between small" style={{ borderTop: '1px solid var(--line)', minHeight: 44, gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0 }}>{l.title}<span className="tiny muted"> · {l.sessions}×</span></span>
            <span className="num">{l.latest.best}</span>
            <span className={`num bold ${l.changePct === undefined ? 'muted' : ''}`} style={{ width: 64, textAlign: 'right' }}>
              {l.changePct === undefined ? '—' : `${l.changePct >= 0 ? '+' : ''}${fmt(l.changePct, 1)}%`}
            </span>
          </div>
        ))}
        <p className="tiny muted" style={{ marginBottom: 0 }}>Best set of the latest session. % compares its estimated 1-rep max with the last session 2+ weeks earlier. Assisted exercises are left out because more assistance shows as more weight.</p>
      </section>
    </>
  );
}

export function HevySettings() {
  const [key] = useLive(() => store.getMeta<string>(HEVY_KEY_META), [], undefined);
  const { push } = useSheets();
  return (
    <section className="card">
      <div className="row between"><h2>Hevy</h2><button className="btn" onClick={() => push(<HevyKeySheet />)}>{key ? 'Change key' : 'Connect'}</button></div>
      <p className="small muted" style={{ marginBottom: 0 }}>
        {key ? `Hevy API key saved on this device (…${key.slice(-4)}). Workouts and waist show on Progress.` : 'Show your Hevy workouts and waist measurements on Progress. Needs Hevy Pro.'}
      </p>
    </section>
  );
}

export function HevyKeySheet() {
  const [cur] = useLive(() => store.getMeta<string>(HEVY_KEY_META), [], undefined);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { pop } = useSheets();
  const toast = useToast();
  useEffect(() => { if (cur) setVal(cur); }, [cur]);
  const v = val.trim();
  return (
    <Sheet title="Connect Hevy" footer={<>
      {cur && <button className="btn danger" onClick={async () => {
        await store.setMeta(HEVY_KEY_META, ''); await store.setMeta(HEVY_CACHE_META, undefined); setVal(''); toast('Hevy disconnected');
      }}>Remove</button>}
      <button className="btn primary grow" disabled={!v || busy} onClick={async () => {
        setBusy(true); setErr('');
        try {
          const n = await checkKey(v);
          await store.setMeta(HEVY_KEY_META, v);
          toast(`Connected · ${n} workout${n === 1 ? '' : 's'} in Hevy`); pop();
        } catch (e) { setErr(e instanceof HevyError ? e.message : 'Couldn’t check the key.'); }
        finally { setBusy(false); }
      }}>{busy ? 'Checking…' : 'Check and save'}</button>
    </>}>
      <div className="stack">
        <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Sign in at <a href="https://hevy.com" target="_blank" rel="noreferrer">hevy.com</a> and open <b>Settings › Developer</b> (needs Hevy Pro).</li>
          <li>Generate or copy your API key and paste it below.</li>
          <li>To track your waist, log it weekly in Hevy under Profile › Measurements.</li>
        </ol>
        <Field label="Hevy API key"><input type="password" autoComplete="off" value={val} onChange={(ev) => setVal(ev.target.value)} placeholder="xxxxxxxx-xxxx-…" /></Field>
        {err && <div className="info small" role="alert">{err}</div>}
        <p className="tiny muted">The key is stored only on this device and sent only to api.hevyapp.com. It’s never included in backup files. Portion only reads from Hevy; it never changes your workouts.</p>
      </div>
    </Sheet>
  );
}
