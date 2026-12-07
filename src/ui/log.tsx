import { useEffect, useRef, useState } from 'react';
import { loadAfcd } from '../lib/afcd';
import * as store from '../lib/db';
import { prettyDate } from '../lib/dates';
import { copyEntries, deleteEntries, logFood, logRecipe, logSavedMeal, quickAdd, repeatCandidates, updateQuick } from '../lib/diary';
import { resolveBarcode, type BarcodeResult } from '../lib/foods';
import { fmt, kjToKcal, parseNum } from '../lib/nutrients';
import { isValidBarcode, searchOff } from '../lib/off';
import { portionNutrients, snapshotOf, unitLabel } from '../lib/portion';
import { recipeSnapshot } from '../lib/recipes';
import { searchFoods, searchLocal, type RecentItem } from '../lib/search';
import type { DiaryEntry, Food, FoodSnapshot, Meal, Nutrients, QtyUnit, Recipe, SavedMeal } from '../lib/types';
import { MEAL_LABEL } from '../lib/types';
import { Field, Icon, NumInput, Sheet, numStr, useEnergy, useLive, usePrefs, useSheets, useToast } from './core';
import { FoodEditor, FoodMeta, MacroLine, MealChips, PortionSheet } from './food';
import { PhotoSheet } from './photo';

export interface Picked { kind: 'food' | 'recipe'; foodId?: string; recipeId?: string; snapshot: FoodSnapshot; amount: number; unit: QtyUnit }

interface Ctx { date: string; meal: Meal }

/** After a log, close everything and offer undo. */
function useLogged() {
  const { closeAll } = useSheets();
  const toast = useToast();
  return (entries: DiaryEntry[], where: string) => {
    closeAll();
    const what = entries.length === 1 ? entries[0].snapshot.name : `${entries.length} items`;
    toast(`Added ${what} to ${where}`, { label: 'Undo', run: () => { deleteEntries(entries.map((e) => e.id)); } });
  };
}

function foodFromRecent(r: RecentItem): Promise<Food> {
  return store.get('foods', r.id).then((f) => f ?? ({ ...r.entry.snapshot, id: r.id, createdAt: Date.now() } as Food));
}

/** Search + pick. In 'log' mode a pick logs to the diary; in 'pick' mode it's returned (recipe ingredient, saved meal item). */
export function LogSheet({ date, meal: m0, mode = 'log', onPick, allowRecipes = true, title, initialQuery = '' }: {
  date: string; meal: Meal; mode?: 'log' | 'pick'; onPick?: (p: Picked) => void; allowRecipes?: boolean; title?: string; initialQuery?: string;
}) {
  const [q, setQ] = useState(initialQuery);
  const [meal, setMeal] = useState(m0);
  const { push, pop } = useSheets();
  const logged = useLogged();
  const [local] = useLive(() => searchLocal(q), [q], { meals: [], recipes: [], recents: [], foods: [] });
  const [afcd, setAfcd] = useState<Food[]>([]);
  const [afcdErr, setAfcdErr] = useState(false);
  const [online, setOnline] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; foods: Food[]; msg?: string; q?: string }>({ state: 'idle', foods: [] });

  useEffect(() => {
    let alive = true;
    if (!q.trim()) { setAfcd([]); return; }
    loadAfcd().then((all) => alive && setAfcd(searchFoods(all, q, 25))).catch(() => alive && setAfcdErr(true));
    return () => { alive = false; };
  }, [q]);

  const where = `${MEAL_LABEL[meal]}${prettyDate(date) === 'Today' ? '' : ` · ${prettyDate(date)}`}`;

  const openFood = (food: Food, amount?: number, unit?: QtyUnit) => {
    push(
      <PortionSheet snapshot={{ ...snapshotOf(food), barcodes: food.barcodes }} amount={amount} unit={unit} meal={meal}
        showMeal={mode === 'log'} confirmLabel={mode === 'log' ? 'Add to diary' : 'Add'}
        onConfirm={async (a, u, m) => {
          if (mode === 'pick') { onPick?.({ kind: 'food', foodId: food.id, snapshot: snapshotOf(food), amount: a, unit: u }); pop(); pop(); return; }
          const e = await logFood(food, date, m, a, u);
          logged([e], MEAL_LABEL[m]);
        }} />,
    );
  };
  const openRecipe = (r: Recipe, amount?: number, unit?: QtyUnit) => {
    const snap = recipeSnapshot(r);
    push(
      <PortionSheet snapshot={snap} amount={amount} unit={unit ?? (r.cookedWeightG ? 'g' : 'serving')} meal={meal}
        showMeal={mode === 'log'} confirmLabel={mode === 'log' ? 'Add to diary' : 'Add'}
        onConfirm={async (a, u, m) => {
          if (mode === 'pick') { onPick?.({ kind: 'recipe', recipeId: r.id, snapshot: snap, amount: a, unit: u }); pop(); pop(); return; }
          const e = await logRecipe(r, date, m, a, u);
          logged([e], MEAL_LABEL[m]);
        }} />,
    );
  };
  const openRecent = async (r: RecentItem) => {
    if (r.kind === 'recipe') {
      const rec = await store.get('recipes', r.id);
      if (rec) openRecipe(rec, r.lastAmount, r.lastUnit);
    } else openFood(await foodFromRecent(r), r.lastAmount, r.lastUnit);
  };
  const quickRecent = async (r: RecentItem) => {
    if (r.kind === 'recipe') {
      const rec = await store.get('recipes', r.id);
      if (rec) logged([await logRecipe(rec, date, meal, r.lastAmount, r.lastUnit)], where);
    } else {
      const f = await foodFromRecent(r);
      if (portionNutrients(f, r.lastAmount, r.lastUnit)) logged([await logFood(f, date, meal, r.lastAmount, r.lastUnit)], where);
    }
  };

  const runOnline = async () => {
    const term = q.trim();
    setOnline({ state: 'loading', foods: [], q: term });
    try {
      const foods = await searchOff(term);
      setOnline({ state: 'done', foods, q: term });
    } catch (e) {
      setOnline({ state: 'error', foods: [], msg: (e as Error).message, q: term });
    }
  };

  const showRecipes = allowRecipes;
  const nothing = q.trim() && !local.meals.length && !local.recipes.length && !local.recents.length && !local.foods.length && !afcd.length;

  return (
    <Sheet title={title ?? (mode === 'log' ? 'Log food' : 'Add ingredient')}>
      <div className="stack">
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setOnline({ state: 'idle', foods: [] }); }}
          placeholder="Search foods, meals, recipes, barcode" autoFocus aria-label="Search food" enterKeyHint="search" />
        {mode === 'log' && <MealChips meal={meal} onChange={setMeal} />}
        <div className="row">
          <button className="btn grow" onClick={() => push(<ScanSheet date={date} meal={meal} mode={mode} onPick={onPick} />)}><Icon name="scan" /> Scan</button>
          {mode === 'log' && <button className="btn grow" onClick={() => push(<PhotoSheet date={date} meal={meal} />)}><Icon name="camera" /> Photo</button>}
          <button className="btn grow" onClick={() => push(<FoodEditor prefillName={q} onSaved={(f) => openFood(f)} />)}><Icon name="plus" /> New food</button>
        </div>
      </div>

      {mode === 'log' && local.meals.length > 0 && <>
        <div className="section-title">Saved meals</div>
        <div className="list">
          {local.meals.slice(0, q ? 10 : 5).map((m) => (
            <button key={m.id} className="item" onClick={() => push(<SavedMealLogSheet meal={m} date={date} slot={meal} />)}>
              <div className="grow"><div className="t">{m.name}</div><div className="small muted">{m.items.length} items · {m.items.map((i) => i.snapshot.name).join(', ')}</div></div>
              <Icon name="chev" />
            </button>
          ))}
        </div>
      </>}

      {local.recents.length > 0 && <>
        <div className="section-title">Recent</div>
        <div className="list">
          {local.recents.map((r) => (
            <div key={r.key} className="item">
              <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, minWidth: 0 }} onClick={() => openRecent(r)}>
                <div className="t ellipsis">{r.name}</div>
                <div className="small muted ellipsis">{r.brand ? `${r.brand} · ` : ''}{r.entry.snapshot.preparation ? `${r.entry.snapshot.preparation} · ` : ''}last {fmt(r.lastAmount, 1)} {unitLabel(r.entry.snapshot, r.lastUnit, r.lastAmount)}</div>
              </button>
              {mode === 'log' && <button className="iconbtn" aria-label={`Add ${r.name} again`} onClick={() => quickRecent(r)} style={{ color: 'var(--accent)' }}><Icon name="plus" /></button>}
            </div>
          ))}
        </div>
      </>}

      {showRecipes && local.recipes.length > 0 && <>
        <div className="section-title">Recipes</div>
        <div className="list">
          {local.recipes.slice(0, q ? 10 : 5).map((r) => (
            <button key={r.id} className="item" onClick={() => openRecipe(r)}>
              <div className="grow"><div className="t">{r.name}</div><div className="small muted">{r.cookedWeightG ? `${fmt(r.cookedWeightG)} g cooked batch` : `${r.servings ?? 1} serving(s)`} · {r.ingredients.length} ingredients</div></div>
              <Icon name="chev" />
            </button>
          ))}
        </div>
      </>}

      {local.foods.length > 0 && <>
        <div className="section-title">My foods</div>
        <FoodList foods={local.foods} onOpen={openFood} />
      </>}

      {afcd.length > 0 && <>
        <div className="section-title">Generic foods · AFCD</div>
        <FoodList foods={afcd} onOpen={openFood} />
      </>}
      {afcdErr && q && <p className="small muted">Generic food database not available offline yet — open the app online once to download it.</p>}

      {q.trim().length >= 2 && (
        <>
          <div className="section-title">Branded products · Open Food Facts</div>
          {online.state === 'idle' && <button className="btn block" onClick={runOnline}><Icon name="search" /> Search Open Food Facts for “{q.trim()}”</button>}
          {online.state === 'loading' && <p className="muted">Searching…</p>}
          {online.state === 'error' && <div className="note">{online.msg}. Your search is kept — try again when online, scan the barcode, or enter the label manually.
            <div className="row" style={{ marginTop: 8 }}><button className="btn" onClick={runOnline}>Retry</button><button className="btn" onClick={() => push(<FoodEditor prefillName={q} onSaved={(f) => openFood(f)} />)}>Enter label</button></div></div>}
          {online.state === 'done' && (online.foods.length ? <FoodList foods={online.foods} onOpen={openFood} /> : <p className="muted small">No products found online.</p>)}
          <p className="tiny muted">Only the search text is sent to Open Food Facts.</p>
        </>
      )}
      {nothing && online.state === 'idle' && <p className="muted">No saved or generic matches.</p>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

function FoodList({ foods, onOpen }: { foods: Food[]; onOpen: (f: Food) => void }) {
  return (
    <div className="list">
      {foods.map((f) => (
        <button key={f.id} className="item" onClick={() => onOpen(f)}>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="t">{f.name}</div>
            <FoodMeta f={f} />
            <div style={{ marginTop: 2 }}><MacroLine n={f.nutrients} /></div>
          </div>
        </button>
      ))}
    </div>
  );
}

// ---------- Quick add ----------
export function QuickAddSheet({ ctx, entry }: { ctx: Ctx; entry?: DiaryEntry }) {
  const { prefs } = usePrefs();
  const logged = useLogged();
  const { pop } = useSheets();
  const n0 = entry?.snapshot.nutrients ?? {};
  const [eUnit, setEUnit] = useState<'kcal' | 'kJ'>(prefs.energy);
  const [name, setName] = useState(entry?.snapshot.name ?? '');
  const [energy, setEnergy] = useState(numStr(n0.kcal === undefined ? undefined : eUnit === 'kJ' ? n0.kcal * 4.184 : n0.kcal));
  const [p, setP] = useState(numStr(n0.protein));
  const [c, setC] = useState(numStr(n0.carbs));
  const [f, setF] = useState(numStr(n0.fat));
  const [fi, setFi] = useState(numStr(n0.fibre));
  const [meal, setMeal] = useState(entry?.meal ?? ctx.meal);
  const e = parseNum(energy);
  const nutrients = (): Nutrients => {
    const n: Nutrients = {};
    if (e !== undefined) n.kcal = eUnit === 'kJ' ? Math.round(kjToKcal(e) * 100) / 100 : e;
    const set = (k: keyof Nutrients, s: string) => { const v = parseNum(s); if (v !== undefined) n[k] = v; };
    set('protein', p); set('carbs', c); set('fat', f); set('fibre', fi);
    return n;
  };
  return (
    <Sheet title={entry ? 'Edit quick add' : 'Quick add'}
      footer={<button className="btn primary block" disabled={e === undefined} onClick={async () => {
        if (entry) { await updateQuick(entry, name.trim() || 'Quick add', nutrients()); pop(); return; }
        logged([await quickAdd(ctx.date, meal, name, nutrients())], MEAL_LABEL[meal]);
      }}>{entry ? 'Save' : 'Add to diary'}</button>}>
      <div className="stack">
        <div className="grid2">
          <Field label={`Energy (${eUnit})`}><NumInput value={energy} onChange={setEnergy} autoFocus placeholder="required" /></Field>
          <Field label="Unit"><div className="seg">{(['kcal', 'kJ'] as const).map((u) => <button key={u} aria-pressed={eUnit === u} onClick={() => setEUnit(u)}>{u}</button>)}</div></Field>
        </div>
        <div className="grid2">
          <Field label="Protein (g)"><NumInput value={p} onChange={setP} placeholder="unknown" /></Field>
          <Field label="Carbs (g)"><NumInput value={c} onChange={setC} placeholder="unknown" /></Field>
          <Field label="Fat (g)"><NumInput value={f} onChange={setF} placeholder="unknown" /></Field>
          <Field label="Fibre (g)"><NumInput value={fi} onChange={setFi} placeholder="unknown" /></Field>
        </div>
        <Field label="Description"><input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="e.g. Thai takeaway" /></Field>
        {!entry && <MealChips meal={meal} onChange={setMeal} />}
        <p className="small muted">Blank values are saved as unknown. Today will flag totals that are missing them.</p>
      </div>
    </Sheet>
  );
}

// ---------- Repeat a meal ----------
export function RepeatSheet({ ctx }: { ctx: Ctx }) {
  const [cands] = useLive(() => repeatCandidates(ctx.date, 14), [ctx.date], []);
  const [meals] = useLive(() => store.all('meals'), [], [] as SavedMeal[]);
  const [target, setTarget] = useState<Meal | 'same'>('same');
  const logged = useLogged();
  const { push } = useSheets();
  const e = useEnergy();
  return (
    <Sheet title="Repeat a meal">
      <div className="small muted" style={{ marginBottom: 6 }}>Add to</div>
      <div className="chips">
        <button className="chip" aria-pressed={target === 'same'} onClick={() => setTarget('same')}>Same meal</button>
        {(['breakfast', 'lunch', 'dinner', 'snacks'] as Meal[]).map((m) => <button key={m} className="chip" aria-pressed={target === m} onClick={() => setTarget(m)}>{MEAL_LABEL[m]}</button>)}
      </div>
      <div className="section-title">Recent meals</div>
      {cands.length === 0 && <p className="muted">Nothing logged in the past two weeks yet.</p>}
      <div className="list">
        {cands.map((c) => {
          const to = target === 'same' ? c.meal : target;
          return (
            <button key={c.date + c.meal} className="item" onClick={async () => {
              const out = await copyEntries(c.entries, ctx.date, to);
              logged(out, MEAL_LABEL[to]);
            }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="t">{prettyDate(c.date, ctx.date)} · {MEAL_LABEL[c.meal]}</div>
                <div className="small muted ellipsis">{c.entries.map((x) => x.snapshot.name).join(', ')}</div>
              </div>
              <div className="small num" style={{ textAlign: 'right' }}>{e.text(c.kcal)}<div className="tiny muted">{c.entries.length} items</div></div>
            </button>
          );
        })}
      </div>
      {meals.length > 0 && <>
        <div className="section-title">Saved meals</div>
        <div className="list">
          {meals.map((m) => (
            <button key={m.id} className="item" onClick={() => push(<SavedMealLogSheet meal={m} date={ctx.date} slot={target === 'same' ? ctx.meal : target} />)}>
              <div className="grow"><div className="t">{m.name}</div><div className="small muted ellipsis">{m.items.map((i) => i.snapshot.name).join(', ')}</div></div>
              <Icon name="chev" />
            </button>
          ))}
        </div>
      </>}
      <p className="small muted" style={{ marginTop: 14 }}>Repeating copies the items. Change any amount afterwards — the original day isn’t touched.</p>
    </Sheet>
  );
}

/** Log a saved meal, adjusting each item's amount independently. */
export function SavedMealLogSheet({ meal, date, slot }: { meal: SavedMeal; date: string; slot: Meal }) {
  const [amounts, setAmounts] = useState(meal.items.map((i) => numStr(i.amount)));
  const [m, setM] = useState(slot);
  const logged = useLogged();
  const e = useEnergy();
  const totals = meal.items.reduce((s, it, i) => {
    const n = portionNutrients(it.snapshot, parseNum(amounts[i]) ?? 0, it.unit);
    return { kcal: s.kcal + (n?.kcal ?? 0), protein: s.protein + (n?.protein ?? 0) };
  }, { kcal: 0, protein: 0 });
  return (
    <Sheet title={meal.name}
      footer={<button className="btn primary block" onClick={async () => {
        const out = await logSavedMeal(meal, date, m, amounts.map((a, i) => parseNum(a) ?? meal.items[i].amount));
        logged(out, MEAL_LABEL[m]);
      }}>Add {meal.items.length} items · {e.text(totals.kcal)}</button>}>
      <div className="stack">
        <MealChips meal={m} onChange={setM} />
        <div className="list">
          {meal.items.map((it, i) => (
            <div className="item" key={i}>
              <div className="grow" style={{ minWidth: 0 }}><div className="t ellipsis">{it.snapshot.name}</div><div className="small muted">{it.snapshot.preparation ?? ''}</div></div>
              <div style={{ width: 90 }}><NumInput value={amounts[i]} onChange={(v) => setAmounts((s) => s.map((x, j) => (j === i ? v : x)))} ariaLabel={`${it.snapshot.name} amount`} /></div>
              <div className="small muted" style={{ width: 56 }}>{unitLabel(it.snapshot, it.unit, parseNum(amounts[i]))}</div>
            </div>
          ))}
        </div>
        <div className="small muted num">Protein {fmt(totals.protein, 1)} g</div>
      </div>
    </Sheet>
  );
}

// ---------- Barcode scanning ----------
export function ScanSheet({ date, meal, mode = 'log', onPick }: { date: string; meal: Meal; mode?: 'log' | 'pick'; onPick?: (p: Picked) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'unavailable'>('starting');
  const [camMsg, setCamMsg] = useState('');
  const [manual, setManual] = useState('');
  const [status, setStatus] = useState<'idle' | 'looking' | BarcodeResult>('idle');
  const { push, pop } = useSheets();
  const logged = useLogged();
  const busy = useRef(false);

  const openFood = (food: Food) => {
    push(
      <PortionSheet snapshot={{ ...snapshotOf(food), barcodes: food.barcodes }} meal={meal} showMeal={mode === 'log'} confirmLabel={mode === 'log' ? 'Add to diary' : 'Add'}
        onConfirm={async (a, u, m) => {
          if (mode === 'pick') { onPick?.({ kind: 'food', foodId: food.id, snapshot: snapshotOf(food), amount: a, unit: u }); pop(); pop(); pop(); return; }
          logged([await logFood(food, date, m, a, u)], MEAL_LABEL[m]);
        }} />,
    );
  };

  const lookup = async (code: string) => {
    if (busy.current) return;
    busy.current = true;
    setManual(code);
    setStatus('looking');
    const r = await resolveBarcode(code);
    setStatus(r);
    busy.current = false;
    if (r.status !== 'missing') openFood(r.food);
  };

  useEffect(() => {
    let controls: { stop: () => void } | null = null;
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCamera('unavailable'); setCamMsg('Camera isn’t available in this browser.'); return; }
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const { BarcodeFormat, DecodeHintType } = await import('@zxing/library');
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
        if (cancelled || !videoRef.current) return;
        controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, videoRef.current, (res) => {
          if (res && !busy.current) {
            const text = res.getText();
            if (isValidBarcode(text)) { navigator.vibrate?.(40); controls?.stop(); setCamera('unavailable'); setCamMsg('Scanned.'); lookup(text); }
          }
        });
        if (cancelled) controls.stop(); else setCamera('on');
      } catch (e) {
        setCamera('unavailable');
        setCamMsg((e as Error).name === 'NotAllowedError' ? 'Camera permission was denied. Enter the barcode below instead.' : 'Couldn’t start the camera. Enter the barcode below.');
      }
    })();
    return () => { cancelled = true; controls?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const missing = typeof status === 'object' && status.status === 'missing' ? status : null;

  return (
    <Sheet title="Scan barcode">
      <div className="stack">
        {camera !== 'unavailable' ? (
          <div className="scanner"><video ref={videoRef} playsInline muted /><div className="frame" /></div>
        ) : camMsg && <div className="info small">{camMsg}</div>}
        {camera === 'starting' && <p className="small muted center">Starting camera…</p>}
        <Field label="Or type the barcode">
          <div className="row">
            <input value={manual} onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))} inputMode="numeric" pattern="[0-9]*" placeholder="e.g. 9300633…" />
            <button className="btn primary" disabled={!isValidBarcode(manual) || status === 'looking'} onClick={() => lookup(manual)}>Find</button>
          </div>
        </Field>
        {status === 'looking' && <p className="muted">Looking up {manual}…</p>}
        {missing && (
          <div className="note" style={{ color: 'var(--ink)' }}>
            <div className="bold">{missing.reason === 'notfound' ? `No nutrition data for ${missing.code}.` : `${missing.message} — barcode ${missing.code} kept.`}</div>
            <div className="small" style={{ marginTop: 4 }}>Enter the details from the package label. It’ll be saved to this barcode and found instantly — even offline — next time.</div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn primary grow" onClick={() => push(<FoodEditor barcode={missing.code} onSaved={(f) => openFood(f)} />)}>Enter label</button>
              {mode === 'log' && <button className="btn grow" onClick={() => push(<PhotoSheet date={date} meal={meal} initialMode="label" barcode={missing.code} />)}><Icon name="camera" /> Photo of label</button>}
              {missing.reason !== 'notfound' && <button className="btn" onClick={() => lookup(missing.code)}>Retry</button>}
            </div>
          </div>
        )}
        <p className="tiny muted">Saved foods are checked first on this device. Otherwise only the barcode is sent to Open Food Facts.</p>
      </div>
    </Sheet>
  );
}
