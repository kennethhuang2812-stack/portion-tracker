import { useEffect, useRef, useState } from 'react';
import { loadAfcd } from '../lib/afcd';
import * as store from '../lib/db';
import { deleteEntries, logFood } from '../lib/diary';
import { fmt, fmtG, parseNum } from '../lib/nutrients';
import { portionNutrients, snapshotOf } from '../lib/portion';
import type { Food, Meal } from '../lib/types';
import { MEAL_LABEL } from '../lib/types';
import { estimateFood, labelToInput, matchFood, prepareImage, type LabelReading, type MealItemReading } from '../lib/vision';
import { Field, Icon, NumInput, Sheet, numStr, useEnergy, useLive, useSheets, useToast } from './core';
import { FoodEditor, MealChips, PortionSheet, SOURCE_LABEL } from './food';
import { LogSheet } from './log';

export const KEY_META = 'anthropicApiKey';

type Mode = 'meal' | 'label';
type Img = Awaited<ReturnType<typeof prepareImage>>;

interface Row { item: MealItemReading; food?: Food; grams: string; include: boolean }

/** Log by photo: recognise a meal (→ matched foods + estimated grams) or read a nutrition label (→ label form). */
export function PhotoSheet({ date, meal: m0, initialMode = 'meal', barcode }: { date: string; meal: Meal; initialMode?: Mode; barcode?: string }) {
  const [key, keyLoaded] = useLive(() => store.getMeta<string>(KEY_META), [], undefined);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [meal, setMeal] = useState(m0);
  const [hint, setHint] = useState('');
  const [img, setImg] = useState<Img | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [err, setErr] = useState('');
  const [summary, setSummary] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const { push, closeAll } = useSheets();
  const toast = useToast();
  const e = useEnergy();

  const analyse = async (image: Img, m: Mode = mode) => {
    setState('busy'); setErr('');
    try {
      const apiKey = key || (await store.getMeta<string>(KEY_META));
      if (!apiKey) throw new Error('Add your Anthropic API key in Settings › Photo recognition first.');
      const { analyseMeal, readLabel } = await import('../lib/claude');
      if (m === 'label') {
        const r: LabelReading = await readLabel(apiKey, image);
        if (!r.is_label) throw new Error('No readable nutrition panel in this photo. Get closer and fill the frame with the panel.');
        setState('done');
        const draft = labelToInput(r, barcode);
        push(<FoodEditor draft={draft} barcode={draft.barcode}
          note={<div className="info small">Read from your photo by Claude. <b>Check every number against the pack</b> before saving.{r.unreadable.length ? <> Couldn’t read: {r.unreadable.join(', ')}.</> : null}</div>}
          onSaved={(f) => push(
            <PortionSheet snapshot={{ ...snapshotOf(f), barcodes: f.barcodes }} meal={meal} confirmLabel="Add to diary"
              onConfirm={async (a, u, mm) => { const x = await logFood(f, date, mm, a, u); closeAll(); toast(`Added ${f.name} to ${MEAL_LABEL[mm]}`, { label: 'Undo', run: () => deleteEntries([x.id]) }); }} />,
          )} />);
        return;
      }
      const r = await analyseMeal(apiKey, image, hint);
      if (!r.is_food || !r.items.length) throw new Error('No food recognised in this photo.');
      const [mine, afcd] = await Promise.all([store.all('foods'), loadAfcd().catch(() => [] as Food[])]);
      setSummary(r.summary);
      setRows(r.items.map((item) => {
        const food = matchFood(item, mine.filter((f) => f.source !== 'ai'), afcd) ?? estimateFood(item);
        return { item, food, grams: numStr(Math.round(item.estimated_grams)), include: !!food };
      }));
      setState('done');
    } catch (ex) {
      setErr((ex as Error).message); setState('error');
    }
  };

  const onFile = async (f?: File | null) => {
    if (!f) return;
    try {
      const prepared = await prepareImage(f);
      setImg(prepared); setRows([]);
      analyse(prepared);
    } catch { setErr('Couldn’t open that image.'); setState('error'); }
  };

  const change = (i: number) => push(
    <LogSheet date={date} meal={meal} mode="pick" allowRecipes={false} title="Choose food" initialQuery={rows[i].item.search_terms}
      onPick={(p) => setRows((s) => s.map((r, j) => (j === i ? {
        ...r, include: true,
        food: { ...(p.snapshot as Food), id: p.foodId ?? `pick:${i}`, createdAt: Date.now() },
        grams: p.unit === 'g' ? numStr(p.amount) : r.grams,
      } : r)))} />,
  );

  const portion = (r: Row) => (r.food ? portionNutrients(r.food, parseNum(r.grams) ?? 0, 'g') : null);
  const chosen = rows.filter((r) => r.include && r.food && portion(r));
  const tot = chosen.reduce((s, r) => { const n = portion(r)!; return { kcal: s.kcal + (n.kcal ?? 0), protein: s.protein + (n.protein ?? 0) }; }, { kcal: 0, protein: 0 });

  const logAll = async () => {
    const ids: string[] = [];
    for (const r of chosen) {
      const food = r.food!.id.startsWith('pick:') ? { ...r.food!, id: store.uid() } : r.food!;
      ids.push((await logFood(food, date, meal, parseNum(r.grams)!, 'g')).id);
    }
    closeAll();
    toast(`Added ${ids.length} item${ids.length === 1 ? '' : 's'} to ${MEAL_LABEL[meal]}`, { label: 'Undo', run: () => deleteEntries(ids) });
  };

  if (keyLoaded && !key) return <ApiKeySheet />;

  return (
    <Sheet title="Log with a photo"
      footer={mode === 'meal' && state === 'done' && rows.length > 0
        ? <button className="btn primary block" disabled={!chosen.length} onClick={logAll}>Add {chosen.length} item{chosen.length === 1 ? '' : 's'} · {e.text(tot.kcal)}</button>
        : undefined}>
      <div className="stack">
        <div className="seg">
          <button aria-pressed={mode === 'meal'} onClick={() => { setMode('meal'); setState('idle'); setRows([]); }}>Meal photo</button>
          <button aria-pressed={mode === 'label'} onClick={() => { setMode('label'); setState('idle'); setRows([]); }}>Nutrition label</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {mode === 'meal'
            ? 'Snap your plate from above. Claude identifies each food and estimates grams; you confirm before anything is logged.'
            : 'Photograph the nutrition information panel straight on. The values are copied into the label form for you to check.'}
        </p>
        {mode === 'meal' && <Field label="Anything the photo can’t show? (optional)"><input value={hint} onChange={(ev) => setHint(ev.target.value)} placeholder="e.g. cooked in 1 tbsp olive oil" /></Field>}
        <div className="row">
          <button className="btn primary grow" onClick={() => camRef.current?.click()}><Icon name="camera" /> Take photo</button>
          <button className="btn grow" onClick={() => libRef.current?.click()}>Choose photo</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="visually-hidden" aria-label="Take photo" onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ''; }} />
        <input ref={libRef} type="file" accept="image/*" className="visually-hidden" aria-label="Choose photo" onChange={(ev) => { onFile(ev.target.files?.[0]); ev.target.value = ''; }} />

        {img && <img src={img.preview} alt="Your photo" style={{ width: '100%', maxHeight: state === 'done' ? 96 : 220, objectFit: 'cover', borderRadius: 14 }} />}
        {state === 'busy' && <div className="info small">Analysing with Claude… this usually takes 10–30 seconds.</div>}
        {state === 'error' && (
          <div className="note">{err}
            {img && <div style={{ marginTop: 8 }}><button className="btn" onClick={() => analyse(img)}>Try again</button></div>}
          </div>
        )}

        {mode === 'meal' && state === 'done' && <>
          {summary && <div className="small" ref={(el) => el?.scrollIntoView({ block: 'start', behavior: 'smooth' })}><b>{summary}</b></div>}
          <MealChips meal={meal} onChange={setMeal} />
          <div className="list">
            {rows.map((r, i) => {
              const n = portion(r);
              return (
                <div key={i} className="item" style={{ alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={r.include} disabled={!r.food} aria-label={`Include ${r.item.name}`}
                    style={{ width: 24, height: 24, minHeight: 0, marginTop: 4 }}
                    onChange={(ev) => setRows((s) => s.map((x, j) => (j === i ? { ...x, include: ev.target.checked } : x)))} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="t">{r.item.name}</div>
                    <div className="row wrap small muted" style={{ gap: 6 }}>
                      <span className={`badge ${r.item.confidence === 'high' ? 'complete' : r.item.confidence === 'low' ? 'partial' : ''}`}>{r.item.confidence} confidence</span>
                      {r.food && <span className="badge src">{SOURCE_LABEL[r.food.source] ?? r.food.source}</span>}
                    </div>
                    <div className="small ellipsis" style={{ marginTop: 2 }}>{r.food ? `→ ${r.food.name}` : 'No match — choose a food'}</div>
                    {r.item.notes && <div className="tiny muted">{r.item.notes}</div>}
                    <div className="small muted num">{n ? `${e.text(n.kcal)} · P ${n.protein === undefined ? '?' : fmtG(n.protein)} g` : ''}</div>
                    <button className="btn ghost" style={{ minHeight: 36, padding: 0 }} onClick={() => change(i)}>Change food</button>
                  </div>
                  <div style={{ width: 92 }}>
                    <NumInput value={r.grams} onChange={(v) => setRows((s) => s.map((x, j) => (j === i ? { ...x, grams: v } : x)))} ariaLabel={`${r.item.name} grams`} />
                    <div className="tiny muted center">grams</div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="tiny muted">Portion sizes from photos are estimates — weigh when it matters. Protein {fmt(tot.protein)} g selected. Matched foods use AFCD or your saved data; “AI estimate” items use Claude’s typical values.</p>
        </>}
        <p className="tiny muted">Photos are resized and sent to Anthropic’s Claude API with your key only when you take or choose one. Nothing else from your diary is sent.</p>
      </div>
    </Sheet>
  );
}

export function ApiKeySheet() {
  const [cur] = useLive(() => store.getMeta<string>(KEY_META), [], undefined);
  const [val, setVal] = useState('');
  const { pop } = useSheets();
  const toast = useToast();
  useEffect(() => { if (cur) setVal(cur); }, [cur]);
  return (
    <Sheet title="Photo recognition" footer={<>
      {cur && <button className="btn danger" onClick={async () => { await store.setMeta(KEY_META, ''); setVal(''); toast('API key removed'); }}>Remove</button>}
      <button className="btn primary grow" disabled={!val.trim().startsWith('sk-')} onClick={async () => { await store.setMeta(KEY_META, val.trim()); toast('API key saved on this device'); pop(); }}>Save key</button>
    </>}>
      <div className="stack">
        <p className="small" style={{ margin: 0 }}>Photo logging uses Anthropic’s Claude vision model. Because this app has no server or account, it uses <b>your own Anthropic API key</b>, which is stored only on this device.</p>
        <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Create a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> (usage is billed to your Anthropic account).</li>
          <li>Paste it below.</li>
        </ol>
        <Field label="Anthropic API key"><input type="password" autoComplete="off" value={val} onChange={(ev) => setVal(ev.target.value)} placeholder="sk-ant-…" /></Field>
        <p className="tiny muted">Only the photo you choose is sent, to api.anthropic.com. The key is never included in backup files. Set a monthly spend limit in the Anthropic Console if you like.</p>
      </div>
    </Sheet>
  );
}
