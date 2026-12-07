import { useMemo, useState, type ReactNode } from 'react';
import * as store from '../lib/db';
import { foodFromLabel, saveUserFood, type LabelInput } from '../lib/foods';
import { NUTRIENTS, fmt, fmtG, kcalToKj, parseNum } from '../lib/nutrients';
import { basisText, defaultPortion, portionNutrients, unitOptions } from '../lib/portion';
import type { Basis, Food, FoodSnapshot, Meal, NutrientKey, Nutrients, QtyUnit, ServingDef } from '../lib/types';
import { MEALS, MEAL_LABEL } from '../lib/types';
import { Field, Icon, NumInput, Sheet, numStr, useEnergy, useSheets, useToast } from './core';

export const SOURCE_LABEL: Record<string, string> = {
  user: 'My food', off: 'Open Food Facts', afcd: 'AFCD', quick: 'Quick add', recipe: 'Recipe', ai: 'AI estimate',
};

type Describable = Pick<FoodSnapshot, 'brand' | 'preparation' | 'source' | 'per' | 'serving'> & { barcodes?: string[]; density?: number };

/** Brand · preparation · source · basis — so cooked vs dry and per-serving vs per-100 g are visible. */
export function FoodMeta({ f, extra }: { f: Describable; extra?: ReactNode }) {
  return (
    <div className="row wrap small muted" style={{ gap: 6, marginTop: 2 }}>
      {f.brand && <span className="bold" style={{ color: 'var(--ink)' }}>{f.brand}</span>}
      {f.preparation && <span className="badge">{f.preparation}</span>}
      <span className="badge src">{SOURCE_LABEL[f.source] ?? f.source}</span>
      <span className="badge">{basisText(f)}</span>
      {extra}
    </div>
  );
}

export function MacroLine({ n }: { n: Nutrients }) {
  const e = useEnergy();
  const g = (k: NutrientKey) => (n[k] === undefined ? '?' : fmtG(n[k]));
  return (
    <span className="small muted num">
      {e.text(n.kcal)} · P {g('protein')} · C {g('carbs')} · F {g('fat')}
    </span>
  );
}

export function NutrientTable({ n, detail = true, missing }: { n: Nutrients; detail?: boolean; missing?: Partial<Record<NutrientKey, number>> }) {
  const e = useEnergy();
  return (
    <table className="ntable">
      <tbody>
        {NUTRIENTS.filter((m) => detail || m.group === 'macro').map((m) => {
          const v = n[m.key];
          const miss = missing?.[m.key];
          let txt: string;
          if (m.key === 'kcal') txt = v === undefined ? 'unknown' : `${fmt(v)} kcal · ${fmt(kcalToKj(v))} kJ`;
          else txt = v === undefined ? 'unknown' : `${m.unit === 'g' ? fmtG(v) : fmt(v, v < 10 ? 1 : 0)} ${m.unit}`;
          if (m.key === 'kcal' && e.unit === 'kJ' && v !== undefined) txt = `${fmt(kcalToKj(v))} kJ · ${fmt(v)} kcal`;
          return (
            <tr key={m.key} className={['sugars', 'satFat'].includes(m.key) ? 'sub' : ''}>
              <td>{m.label}</td>
              <td className={v === undefined ? 'muted' : ''}>{txt}{miss ? <span className="muted tiny"> · {miss} missing</span> : null}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function MealChips({ meal, onChange }: { meal: Meal; onChange: (m: Meal) => void }) {
  return (
    <div className="chips" role="group" aria-label="Meal">
      {MEALS.map((m) => (
        <button key={m} className="chip" aria-pressed={meal === m} onClick={() => onChange(m)}>{MEAL_LABEL[m]}</button>
      ))}
    </div>
  );
}

/**
 * Choose an amount for a food and see the calculated nutrients.
 * Used for logging, for editing a diary entry and for adding recipe ingredients.
 */
export function PortionSheet({ snapshot, title, amount: a0, unit: u0, meal: m0, showMeal = true, confirmLabel, onConfirm, children, footerExtra }: {
  snapshot: FoodSnapshot & { barcodes?: string[] };
  title?: string;
  amount?: number;
  unit?: QtyUnit;
  meal?: Meal;
  showMeal?: boolean;
  confirmLabel: string;
  onConfirm: (amount: number, unit: QtyUnit, meal: Meal) => void | Promise<void>;
  children?: ReactNode;
  footerExtra?: ReactNode;
}) {
  const options = useMemo(() => unitOptions(snapshot), [snapshot]);
  const def = defaultPortion(snapshot);
  const [unit, setUnit] = useState<QtyUnit>(u0 && options.some((o) => o.unit === u0) ? u0 : options[0]?.unit ?? def.unit);
  const [amount, setAmount] = useState(numStr(a0 ?? (def.unit === unit ? def.amount : unit === 'serving' || unit.startsWith('unit:') ? 1 : 100)));
  const [meal, setMeal] = useState<Meal>(m0 ?? 'snacks');
  const [busy, setBusy] = useState(false);
  const amt = parseNum(amount);
  const n = amt !== undefined ? portionNutrients(snapshot, amt, unit) : null;
  const e = useEnergy();
  const volumeOnly = snapshot.per === 'mL100' && !snapshot.density;

  return (
    <Sheet
      title={title ?? snapshot.name}
      footer={<>
        {footerExtra}
        <button className="btn primary grow" disabled={!n || busy}
          onClick={async () => { setBusy(true); try { await onConfirm(amt!, unit, meal); } finally { setBusy(false); } }}>
          {confirmLabel}
        </button>
      </>}
    >
      <div className="stack">
        <div>
          <div className="bold">{snapshot.name}</div>
          <FoodMeta f={snapshot} />
        </div>
        <div className="amount">
          <NumInput value={amount} onChange={setAmount} autoFocus ariaLabel="Amount" />
          <select value={unit} onChange={(ev) => setUnit(ev.target.value)} aria-label="Unit">
            {options.map((o) => <option key={o.unit} value={o.unit}>{o.label}</option>)}
          </select>
        </div>
        {volumeOnly && <div className="tiny muted">Label is per 100 mL. Grams aren’t offered because this food has no known density.</div>}
        {showMeal && <MealChips meal={meal} onChange={setMeal} />}
        <div className="card" style={{ margin: 0 }}>
          {n ? (
            <>
              <div className="row between">
                <div><div className="tiny muted bold">ENERGY</div><div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{e.text(n.kcal)}</div></div>
                <div style={{ textAlign: 'right' }}><div className="tiny muted bold">PROTEIN</div><div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--protein)' }}>{n.protein === undefined ? '?' : `${fmtG(n.protein)} g`}</div></div>
              </div>
              <details style={{ marginTop: 8 }}>
                <summary className="small muted">All nutrients</summary>
                <NutrientTable n={n} />
              </details>
              <div className="row" style={{ marginTop: 6 }}><MacroLine n={n} /></div>
            </>
          ) : <div className="muted">Enter an amount{amt !== undefined ? ' in a unit this food supports' : ''}.</div>}
        </div>
        {children}
      </div>
    </Sheet>
  );
}

// ---------- Food editor (package label / manual entry) ----------
const LABEL_FIELDS: { key: NutrientKey; label: string; unit: string }[] = [
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'fat', label: 'Fat, total', unit: 'g' },
  { key: 'satFat', label: '– saturated', unit: 'g' },
  { key: 'carbs', label: 'Carbohydrate', unit: 'g' },
  { key: 'sugars', label: '– sugars', unit: 'g' },
  { key: 'fibre', label: 'Dietary fibre', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
  { key: 'potassium', label: 'Potassium', unit: 'mg' },
  { key: 'calcium', label: 'Calcium', unit: 'mg' },
  { key: 'caffeine', label: 'Caffeine', unit: 'mg' },
];

export function FoodEditor({ food, barcode, prefillName, onSaved, note, draft }: {
  food?: Food; barcode?: string; prefillName?: string; onSaved?: (f: Food) => void; note?: ReactNode; draft?: LabelInput;
}) {
  const { pop } = useSheets();
  const toast = useToast();
  const label = food?.label ?? (draft ? { energyUnit: draft.energyUnit, energy: draft.energy, basis: draft.basis, values: draft.values } : undefined);
  const [name, setName] = useState(food?.name ?? draft?.name ?? prefillName ?? '');
  const [brand, setBrand] = useState(food?.brand ?? draft?.brand ?? '');
  const [prep, setPrep] = useState(food?.preparation ?? '');
  const [code, setCode] = useState(barcode ?? draft?.barcode ?? food?.barcodes?.[0] ?? '');
  const [basis, setBasis] = useState<Basis>(label?.basis ?? food?.per ?? 'g100');
  const [eUnit, setEUnit] = useState<'kJ' | 'kcal'>(label?.energyUnit ?? 'kJ');
  const [energy, setEnergy] = useState(numStr(label?.energy ?? (food ? (label?.energyUnit === 'kJ' ? undefined : food.nutrients.kcal) : undefined)));
  const src = label?.values ?? food?.nutrients ?? {};
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(LABEL_FIELDS.map((f) => [f.key, numStr(src[f.key])])));
  const srv = food?.serving ?? draft?.serving;
  const [servLabel, setServLabel] = useState(srv?.label ?? '');
  const [servAmt, setServAmt] = useState(numStr(srv?.g ?? srv?.mL));
  const [servUnit, setServUnit] = useState<'g' | 'mL'>(srv?.mL !== undefined ? 'mL' : basis === 'mL100' ? 'mL' : 'g');
  const [density, setDensity] = useState(numStr(food?.density));
  const [units, setUnits] = useState<{ label: string; amt: string; u: 'g' | 'mL' }[]>(
    (food?.units ?? []).map((u) => ({ label: u.label, amt: numStr(u.g ?? u.mL), u: u.mL !== undefined ? 'mL' : 'g' })),
  );

  const save = async () => {
    const values: Nutrients = {};
    for (const f of LABEL_FIELDS) { const v = parseNum(vals[f.key] ?? ''); if (v !== undefined) values[f.key] = v; }
    // keep previously stored nutrients that this simple form doesn't show (e.g. AFCD/OFF micronutrients)
    if (food) for (const [k, v] of Object.entries(food.label?.values ?? food.nutrients)) {
      if (!LABEL_FIELDS.some((f) => f.key === k) && k !== 'kcal' && v !== undefined) values[k as NutrientKey] = v;
    }
    const sAmt = parseNum(servAmt);
    const serving: ServingDef | undefined = sAmt || basis === 'serving'
      ? { label: servLabel.trim() || 'serving', ...(sAmt ? (servUnit === 'g' ? { g: sAmt } : { mL: sAmt }) : {}) }
      : undefined;
    const input: LabelInput = {
      id: food?.source === 'afcd' ? undefined : food?.id,
      name, brand, preparation: prep, barcode: code, basis, energyUnit: eUnit, energy: parseNum(energy), values, serving,
      units: units.map((u) => { const v = parseNum(u.amt); return { label: u.label.trim(), ...(v ? (u.u === 'g' ? { g: v } : { mL: v }) : {}) }; }),
      density: parseNum(density),
    };
    const f = foodFromLabel(input, food?.source === 'afcd' ? undefined : food);
    await saveUserFood(f);
    toast(food ? 'Food updated — earlier diary entries keep their values' : 'Food saved');
    pop();
    onSaved?.(f);
  };

  const valid = name.trim().length > 0 && parseNum(energy) !== undefined && (basis !== 'serving' || true);

  return (
    <Sheet title={food ? (food.source === 'afcd' ? 'Copy as my food' : 'Edit food') : draft ? 'Check label values' : 'New food from label'}
      footer={<button className="btn primary block" disabled={!valid} onClick={save}>Save food</button>}>
      <div className="stack">
        {note}
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Greek yoghurt, no fat" autoFocus={!food} /></Field>
        <div className="grid2">
          <Field label="Brand"><input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="optional" /></Field>
          <Field label="Preparation"><input value={prep} onChange={(e) => setPrep(e.target.value)} placeholder="cooked, dry, drained…" list="prep-list" /></Field>
        </div>
        <datalist id="prep-list">{['raw', 'cooked', 'dry', 'uncooked', 'boiled', 'drained', 'prepared', 'as sold'].map((p) => <option key={p} value={p} />)}</datalist>
        <Field label="Barcode"><input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="optional" /></Field>

        <div className="section-title">Nutrition information panel</div>
        <Field label="Values are">
          <div className="seg">
            {(['g100', 'mL100', 'serving'] as Basis[]).map((b) => (
              <button key={b} aria-pressed={basis === b} onClick={() => { setBasis(b); if (b === 'mL100') setServUnit('mL'); if (b === 'g100') setServUnit('g'); }}>
                {b === 'g100' ? 'per 100 g' : b === 'mL100' ? 'per 100 mL' : 'per serving'}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid2">
          <Field label={`Energy (${eUnit})`}><NumInput value={energy} onChange={setEnergy} placeholder={eUnit} /></Field>
          <Field label="Energy unit on label">
            <div className="seg">{(['kJ', 'kcal'] as const).map((u) => <button key={u} aria-pressed={eUnit === u} onClick={() => setEUnit(u)}>{u}</button>)}</div>
          </Field>
        </div>
        {parseNum(energy) !== undefined && (
          <div className="tiny muted">= {eUnit === 'kJ' ? `${fmt(parseNum(energy)! / 4.184)} kcal` : `${fmt(parseNum(energy)! * 4.184)} kJ`} (1 kcal = 4.184 kJ). Original label value is kept.</div>
        )}
        <div className="grid2">
          {LABEL_FIELDS.map((f) => (
            <Field key={f.key} label={`${f.label} (${f.unit})`}>
              <NumInput value={vals[f.key] ?? ''} onChange={(v) => setVals((s) => ({ ...s, [f.key]: v }))} placeholder="unknown" />
            </Field>
          ))}
        </div>
        <div className="tiny muted">Leave a value blank if the label doesn’t show it — it stays “unknown”, not zero.</div>

        <div className="section-title">Serving size</div>
        <div className="grid3">
          <Field label="Name"><input value={servLabel} onChange={(e) => setServLabel(e.target.value)} placeholder="1 tub" /></Field>
          <Field label="Size"><NumInput value={servAmt} onChange={setServAmt} placeholder={basis === 'serving' ? 'required for g' : 'optional'} /></Field>
          <Field label="Unit">
            <select value={servUnit} onChange={(e) => setServUnit(e.target.value as 'g' | 'mL')}><option value="g">g</option><option value="mL">mL</option></select>
          </Field>
        </div>
        <Field label="Density (g per mL)" hint="Only if the label or a reliable source gives it. Enables converting between g and mL.">
          <NumInput value={density} onChange={setDensity} placeholder="unknown" />
        </Field>

        <div className="section-title">Household units</div>
        {units.map((u, i) => (
          <div className="grid3" key={i}>
            <input value={u.label} placeholder="1 cup" onChange={(e) => setUnits((s) => s.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Unit name" />
            <NumInput value={u.amt} onChange={(v) => setUnits((s) => s.map((x, j) => (j === i ? { ...x, amt: v } : x)))} placeholder="amount" ariaLabel="Unit size" />
            <select value={u.u} onChange={(e) => setUnits((s) => s.map((x, j) => (j === i ? { ...x, u: e.target.value as 'g' | 'mL' } : x)))} aria-label="Unit measure">
              <option value="g">g</option><option value="mL">mL</option>
            </select>
          </div>
        ))}
        <button className="btn ghost" onClick={() => setUnits((s) => [...s, { label: '', amt: '', u: 'g' }])}><Icon name="plus" /> Add unit (e.g. 1 cup = 185 g)</button>
      </div>
    </Sheet>
  );
}

/** Full detail for a food: original label values, all nutrients, actions. */
export function FoodDetail({ food, onLog }: { food: Food; onLog?: (f: Food) => void }) {
  const { push, pop } = useSheets();
  const toast = useToast();
  const [fav, setFav] = useState(!!food.favourite);
  const isSaved = food.createdAt > 0;
  return (
    <Sheet title="Food"
      footer={<>
        {food.source !== 'afcd' && <button className="btn" onClick={() => push(<FoodEditor food={food} />)}>Edit</button>}
        {food.source === 'afcd' && <button className="btn" onClick={() => push(<FoodEditor food={food} />)}>Copy &amp; edit</button>}
        {onLog && <button className="btn primary grow" onClick={() => onLog(food)}>Log this food</button>}
      </>}>
      <div className="stack">
        <div className="row">
          <div className="grow"><h2>{food.name}</h2><FoodMeta f={food} /></div>
          <button className="iconbtn" aria-label={fav ? 'Remove favourite' : 'Add favourite'} style={{ color: fav ? 'var(--warn)' : undefined }}
            onClick={async () => { const next = !fav; setFav(next); await store.put('foods', { ...food, favourite: next, createdAt: food.createdAt || Date.now() }); }}>
            <Icon name="star" filled={fav} />
          </button>
        </div>
        {food.barcodes?.length ? <div className="small muted">Barcode {food.barcodes.join(', ')}</div> : null}
        {food.label && (
          <div className="info small">
            <b>Original label:</b> {food.label.energy !== undefined ? `${fmt(food.label.energy)} ${food.label.energyUnit}` : 'energy not given'} {food.label.basisText ?? basisText(food)}
          </div>
        )}
        {food.density ? <div className="small muted">Density {food.density} g/mL</div> : null}
        {food.serving && <div className="small muted">Serving: {food.serving.label}{food.serving.g ? ` = ${food.serving.g} g` : ''}{food.serving.mL ? ` = ${food.serving.mL} mL` : ''}</div>}
        {food.units?.map((u, i) => <div key={i} className="small muted">{u.label}{u.g ? ` = ${u.g} g` : ''}{u.mL ? ` = ${u.mL} mL` : ''}</div>)}
        <div className="section-title">Nutrients {basisText(food)}</div>
        <NutrientTable n={food.nutrients} />
        {food.source === 'afcd' && <p className="tiny muted">Source: Australian Food Composition Database Release 3, © Food Standards Australia New Zealand, CC BY 4.0. Food key {food.sourceRef}.</p>}
        {food.source === 'off' && <p className="tiny muted">Source: Open Food Facts (ODbL). Product data is crowd-sourced — check it against the pack.</p>}
        {isSaved && food.source !== 'afcd' && (
          <button className="btn danger" onClick={async () => {
            if (!confirm(`Delete “${food.name}” from your foods? Diary entries keep their stored values.`)) return;
            await store.del('foods', food.id); toast('Food deleted'); pop();
          }}><Icon name="trash" /> Delete food</button>
        )}
      </div>
    </Sheet>
  );
}

export const asPortionable = (f: Food) => f;
export { defaultPortion };
