import { useEffect, useState } from 'react';
import { applyImport, download, exportBackup, exportCsv, planImport, type ImportPlan } from '../lib/backup';
import * as store from '../lib/db';
import { prettyDate, today } from '../lib/dates';
import { fmt, parseNum } from '../lib/nutrients';
import { allTargets, GOAL_LABEL, setTargets, targetFor } from '../lib/targets';
import type { Goal } from '../lib/types';
import { Field, NumInput, Sheet, numStr, useLive, usePrefs, useSheets, useToast } from './core';
import { ApiKeySheet, KEY_META } from './photo';
import { HevySettings } from './training';

export function Settings() {
  const [targets] = useLive(() => allTargets(), [], []);
  const current = targetFor(targets, today());
  const { prefs, setPrefs } = usePrefs();
  const { push } = useSheets();
  useEffect(() => {
    const preset = presetFromHash(location.hash);
    if (!preset) return;
    history.replaceState(null, '', '#/settings');
    push(<TargetSheet preset={preset} />);
  }, []);
  const toast = useToast();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [lastBackup] = useLive(() => store.getMeta<string>('lastBackup'), [], undefined);

  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted).catch(() => {}); }, []);

  return (
    <div className="screen no-actions">
      <h1 style={{ margin: '6px 0 12px' }}>Settings</h1>

      <section className="card">
        <div className="row between"><h2>Targets</h2><button className="btn" onClick={() => push(<TargetSheet />)}>Change</button></div>
        {current ? (
          <div className="small" style={{ marginTop: 8 }}>
            <div><b>{GOAL_LABEL[current.goal]}</b> since {prettyDate(current.from)}</div>
            <div className="num">{current.kcal ? `${fmt(current.kcal)} kcal (${fmt(current.kcal * 4.184)} kJ)` : 'No energy target'} · {current.protein ? `${fmt(current.protein)} g protein` : 'no protein target'}</div>
            <div className="muted num">{[current.carbs && `C ${current.carbs} g`, current.fat && `F ${current.fat} g`, current.fibre && `Fibre ${current.fibre} g`].filter(Boolean).join(' · ')}</div>
          </div>
        ) : <p className="small muted">No targets yet. Set your own calorie and protein targets — the app doesn’t prescribe any.</p>}
        {targets.length > 0 && (
          <details style={{ marginTop: 8 }}>
            <summary className="small muted">Target history ({targets.length})</summary>
            {[...targets].reverse().map((t) => (
              <div key={t.id} className="row between small" style={{ borderTop: '1px solid var(--line)', minHeight: 44 }}>
                <span>From {t.from} · {GOAL_LABEL[t.goal]}</span>
                <span className="num">{t.kcal ?? '—'} kcal · {t.protein ?? '—'} g P</span>
                <button className="btn ghost" onClick={() => push(<TargetSheet initial={t} />)}>Edit</button>
              </div>
            ))}
          </details>
        )}
      </section>

      <section className="card">
        <h2>Display</h2>
        <Field label="Show energy in">
          <div className="seg">{(['kcal', 'kJ'] as const).map((u) => <button key={u} aria-pressed={prefs.energy === u} onClick={() => setPrefs({ ...prefs, energy: u })}>{u}</button>)}</div>
        </Field>
        <p className="tiny muted">Converted with 1 kcal = 4.184 kJ. Package labels keep their original values.</p>
      </section>

      <PhotoSettings />

      <HevySettings />

      <section className="card stack">
        <h2>Your data</h2>
        <p className="small muted" style={{ margin: 0 }}>Everything is stored only in this browser on this device. There’s no account and no server. Back up before changing phones or clearing Safari data.</p>
        <div className="small">Last backup: <b>{lastBackup ? new Date(lastBackup).toLocaleString('en-AU') : 'never'}</b></div>
        <button className="btn primary block" onClick={async () => {
          const b = await exportBackup();
          download(`portion-backup-${today()}.json`, JSON.stringify(b, null, 1), 'application/json');
          await store.setMeta('lastBackup', new Date().toISOString());
        }}>Download full backup (JSON)</button>
        <label className="btn block">
          Restore from backup…
          <input type="file" accept="application/json,.json" className="visually-hidden" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { push(<RestoreSheet plan={await planImport(await file.text())} />); }
            catch (err) { toast(`Can’t restore: ${(err as Error).message}`); }
          }} />
        </label>
        <button className="btn block" onClick={async () => download(`portion-diary-${today()}.csv`, await exportCsv(), 'text/csv')}>Export diary (CSV)</button>
        {persisted === false && (
          <button className="btn block" onClick={async () => {
            const ok = await navigator.storage?.persist?.();
            setPersisted(!!ok);
            toast(ok ? 'Storage marked persistent' : 'The browser declined — keep regular backups');
          }}>Ask browser to keep data persistent</button>
        )}
        {persisted && <p className="tiny muted" style={{ margin: 0 }}>Persistent storage is on.</p>}
      </section>

      <section className="card small">
        <h2>Install on iPhone</h2>
        <ol style={{ paddingLeft: 18 }}>
          <li>Open this page in Safari.</li>
          <li>Tap the Share button, then <b>Add to Home Screen</b>.</li>
          <li>Open Portion from the Home Screen. After the first load it works offline for diary, saved foods and recipes.</li>
        </ol>
        <p className="tiny muted">Note: a Home Screen app has its own storage, separate from Safari tabs. Use backup/restore to move data between them.</p>
      </section>

      <section className="card small">
        <h2>Data sources &amp; privacy</h2>
        <p><b>Generic foods:</b> Australian Food Composition Database – Release 3, © Food Standards Australia New Zealand, licensed under CC BY 4.0. Bundled with the app; energy uses “Energy with dietary fibre, equated”.</p>
        <p><b>Branded products:</b> Open Food Facts, available under the Open Database Licence (ODbL); contents under the Database Contents Licence. Crowd-sourced — check against the pack.</p>
        <p><b>Privacy:</b> Online lookups send only the barcode or search words to Open Food Facts. Your diary, weights and targets never leave this device unless you export them.</p>
        <p className="tiny muted">Portion is an independent app. It isn’t affiliated with or endorsed by FSANZ, Open Food Facts or any other tracker.</p>
      </section>
    </div>
  );
}

/** Reads a shared targets link: #/settings?targets=goal:maintain,kcal:3200,protein:210,carbs:410,fat:80,fibre:35 */
export function presetFromHash(hash: string): Partial<import('../lib/types').TargetPeriod> | null {
  const q = hash.split('?')[1];
  if (!q) return null;
  const raw = new URLSearchParams(q).get('targets');
  if (!raw) return null;
  const out: Record<string, unknown> = {};
  for (const part of raw.split(',')) {
    const [k, v] = part.split(':').map((x) => x?.trim());
    if (!k || !v) continue;
    if (k === 'goal') { if (v === 'lose' || v === 'maintain' || v === 'gain') out.goal = v; continue; }
    if (k === 'kj') { const n = Number(v); if (n > 0 && n < 100000) out.kcal = Math.round(n / 4.184); continue; }
    if (['kcal', 'protein', 'carbs', 'fat', 'fibre'].includes(k)) { const n = Number(v); if (n > 0 && n < 100000) out[k] = n; }
  }
  return Object.keys(out).length ? out : null;
}

function TargetSheet({ initial, preset }: { initial?: import('../lib/types').TargetPeriod; preset?: Partial<import('../lib/types').TargetPeriod> }) {
  const [targets] = useLive(() => allTargets(), [], []);
  const base = preset ?? initial ?? targetFor(targets, today());
  const { pop } = useSheets();
  const toast = useToast();
  const [from, setFrom] = useState(initial?.from ?? today());
  const [goal, setGoal] = useState<Goal>(base?.goal ?? 'maintain');
  const [kcal, setKcal] = useState(numStr(base?.kcal));
  const [kj, setKj] = useState(base?.kcal ? numStr(Math.round(base.kcal * 4.184)) : '');
  const [protein, setProtein] = useState(numStr(base?.protein));
  const [carbs, setCarbs] = useState(numStr(base?.carbs));
  const [fat, setFat] = useState(numStr(base?.fat));
  const [fibre, setFibre] = useState(numStr(base?.fibre));
  return (
    <Sheet title="Targets" footer={<>
      {initial && <button className="btn danger" onClick={async () => { await store.del('targets', initial.id); pop(); toast('Target period removed'); }}>Delete</button>}
      <button className="btn primary grow" onClick={async () => {
        await setTargets(from, { goal, kcal: parseNum(kcal), protein: parseNum(protein), carbs: parseNum(carbs), fat: parseNum(fat), fibre: parseNum(fibre) });
        if (initial && initial.from !== from) await store.del('targets', initial.id);
        pop(); toast(`Targets apply from ${prettyDate(from)}`);
      }}>Save</button>
    </>}>
      <div className="stack">
        <Field label="Goal">
          <div className="seg">{(['lose', 'maintain', 'gain'] as Goal[]).map((g) => <button key={g} aria-pressed={goal === g} onClick={() => setGoal(g)}>{GOAL_LABEL[g]}</button>)}</div>
        </Field>
        <Field label="Applies from" hint="Earlier days keep the targets that applied then."><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <div className="grid2">
          <Field label="Energy (kcal)"><NumInput value={kcal} onChange={(v) => { setKcal(v); const n = parseNum(v); setKj(n ? String(Math.round(n * 4.184)) : ''); }} placeholder="kcal" /></Field>
          <Field label="or (kJ)"><NumInput value={kj} onChange={(v) => { setKj(v); const n = parseNum(v); setKcal(n ? String(Math.round(n / 4.184)) : ''); }} placeholder="kJ" /></Field>
        </div>
        <Field label="Protein (g)"><NumInput value={protein} onChange={setProtein} placeholder="g per day" /></Field>
        <div className="grid3">
          <Field label="Carbs (g)"><NumInput value={carbs} onChange={setCarbs} placeholder="opt." /></Field>
          <Field label="Fat (g)"><NumInput value={fat} onChange={setFat} placeholder="opt." /></Field>
          <Field label="Fibre (g)"><NumInput value={fibre} onChange={setFibre} placeholder="opt." /></Field>
        </div>
        <p className="small muted">Choose numbers that suit you (or that a dietitian gave you). Review Progress every week or two and adjust from a new date.</p>
      </div>
    </Sheet>
  );
}

function RestoreSheet({ plan }: { plan: ImportPlan }) {
  const { pop } = useSheets();
  const toast = useToast();
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const c = plan.counts;
  const labels: Record<string, string> = { entries: 'Diary entries', foods: 'Foods', recipes: 'Recipes', meals: 'Saved meals', targets: 'Target periods', weighins: 'Weigh-ins', days: 'Day statuses' };
  return (
    <Sheet title="Restore backup" footer={<button className="btn primary block" onClick={async () => {
      if (mode === 'replace' && !confirm('Replace ALL data on this device with the backup?')) return;
      await applyImport(plan, mode); pop(); toast('Backup restored');
    }}>{mode === 'merge' ? 'Merge into this device' : 'Replace everything'}</button>}>
      <div className="stack">
        <p className="small">Backup from {new Date(plan.backup.exportedAt).toLocaleString('en-AU')} is valid. Nothing has been changed yet.</p>
        <table className="ntable">
          <tbody>
            {Object.entries(c).map(([k, v]) => (
              <tr key={k}><td>{labels[k] ?? k}</td><td>{v.total} · {v.new} new · {v.updated} changed · {v.unchanged} same</td></tr>
            ))}
          </tbody>
        </table>
        <div className="seg">
          <button aria-pressed={mode === 'merge'} onClick={() => setMode('merge')}>Merge</button>
          <button aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>Replace</button>
        </div>
        <p className="small muted">{mode === 'merge'
          ? 'Merge adds new records and updates matching ones by ID. Restoring the same backup twice never creates duplicates.'
          : 'Replace deletes everything on this device first, then restores the backup exactly.'}</p>
      </div>
    </Sheet>
  );
}

function PhotoSettings() {
  const [key] = useLive(() => store.getMeta<string>(KEY_META), [], undefined);
  const { push } = useSheets();
  return (
    <section className="card">
      <div className="row between"><h2>Photo recognition</h2><button className="btn" onClick={() => push(<ApiKeySheet />)}>{key ? 'Change key' : 'Set up'}</button></div>
      <p className="small muted" style={{ marginBottom: 0 }}>
        {key ? `Claude API key saved on this device (…${key.slice(-4)}).` : 'Log meals and read nutrition labels from photos using Claude. Needs your own Anthropic API key.'}
        {' '}Photos are only sent when you take or choose one.
      </p>
    </section>
  );
}
