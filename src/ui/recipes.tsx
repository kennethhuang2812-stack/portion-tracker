import { useState } from 'react';
import * as store from '../lib/db';
import { today } from '../lib/dates';
import { saveMeal } from '../lib/diary';
import { fmt, fmtG, nutrientMeta, parseNum, scale } from '../lib/nutrients';
import { portionNutrients, unitLabel } from '../lib/portion';
import { recipeSnapshot, recipeTotals } from '../lib/recipes';
import type { Recipe, RecipeIngredient, SavedMeal, SavedMealItem } from '../lib/types';
import { Field, Icon, NumInput, Sheet, numStr, useEnergy, useSheets, useToast } from './core';
import { NutrientTable } from './food';
import { LogSheet } from './log';

/** Build a recipe from weighed ingredients and a final cooked batch weight. */
export function RecipeEditor({ recipe }: { recipe?: Recipe }) {
  const { push, pop } = useSheets();
  const toast = useToast();
  const e = useEnergy();
  const [name, setName] = useState(recipe?.name ?? '');
  const [ings, setIngs] = useState<RecipeIngredient[]>(recipe?.ingredients ?? []);
  const [cooked, setCooked] = useState(numStr(recipe?.cookedWeightG));
  const [servings, setServings] = useState(numStr(recipe?.servings));
  const [notes, setNotes] = useState(recipe?.notes ?? '');

  const draft: Recipe = {
    id: recipe?.id ?? store.uid(), name: name.trim(), ingredients: ings, cookedWeightG: parseNum(cooked), servings: parseNum(servings),
    notes, createdAt: recipe?.createdAt ?? Date.now(), updatedAt: Date.now(),
  };
  const totals = recipeTotals(draft);
  const per = draft.cookedWeightG ? scale(totals.nutrients, 100 / draft.cookedWeightG) : undefined;
  const perServing = draft.servings ? scale(totals.nutrients, 1 / draft.servings) : undefined;

  const save = async () => {
    await store.put('recipes', draft);
    toast(recipe ? 'Recipe updated — earlier diary entries keep their values' : 'Recipe saved');
    pop();
  };

  return (
    <Sheet title={recipe ? 'Edit recipe' : 'New recipe'}
      footer={<button className="btn primary block" disabled={!draft.name || !ings.length} onClick={save}>Save recipe</button>}>
      <div className="stack">
        <Field label="Name"><input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="e.g. Chicken curry (meal prep)" autoFocus={!recipe} /></Field>
        <div className="section-title">Ingredients (weighed raw / as used)</div>
        <div className="list">
          {ings.map((ing, i) => {
            const n = portionNutrients(ing.snapshot, ing.amount, ing.unit);
            return (
              <div className="item" key={i}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t ellipsis">{ing.snapshot.name}</div>
                  <div className="small muted">{ing.snapshot.preparation ? `${ing.snapshot.preparation} · ` : ''}{e.text(n?.kcal)} · P {fmtG(n?.protein)} g</div>
                </div>
                <div style={{ width: 84 }}><NumInput value={numStr(ing.amount)} onChange={(v) => setIngs((s) => s.map((x, j) => (j === i ? { ...x, amount: parseNum(v) ?? 0 } : x)))} ariaLabel={`${ing.snapshot.name} amount`} /></div>
                <div className="small muted" style={{ width: 40 }}>{unitLabel(ing.snapshot, ing.unit, ing.amount)}</div>
                <button className="iconbtn" aria-label={`Remove ${ing.snapshot.name}`} onClick={() => setIngs((s) => s.filter((_, j) => j !== i))}><Icon name="close" /></button>
              </div>
            );
          })}
        </div>
        <button className="btn block" onClick={() => push(<LogSheet date={today()} meal="dinner" mode="pick" allowRecipes={false} title="Add ingredient"
          onPick={(p) => setIngs((s) => [...s, { foodId: p.foodId, snapshot: p.snapshot, amount: p.amount, unit: p.unit }])} />)}>
          <Icon name="plus" /> Add ingredient
        </button>

        <div className="grid2">
          <Field label="Cooked batch weight (g)" hint={totals.rawWeightG ? `Ingredients weigh ${fmt(totals.rawWeightG)} g raw` : 'Weigh the finished pot, minus the pot'}>
            <NumInput value={cooked} onChange={setCooked} placeholder="e.g. 1200" />
          </Field>
          <Field label="Servings in batch" hint="optional"><NumInput value={servings} onChange={setServings} placeholder="e.g. 4" /></Field>
        </div>

        <div className="card" style={{ margin: 0 }}>
          <div className="row between"><span className="bold">Whole batch</span><span className="num">{e.text(totals.nutrients.kcal)} · P {fmtG(totals.nutrients.protein)} g</span></div>
          {per && <div className="row between small"><span>Per 100 g cooked</span><span className="num">{e.text(per.kcal)} · P {fmtG(per.protein)} g</span></div>}
          {perServing && <div className="row between small"><span>Per serving{draft.cookedWeightG ? ` (${fmt(draft.cookedWeightG / draft.servings!)} g)` : ''}</span><span className="num">{e.text(perServing.kcal)} · P {fmtG(perServing.protein)} g</span></div>}
          {!draft.cookedWeightG && <p className="small muted">Add the cooked weight to log portions by grams (e.g. 350 g of curry).</p>}
          {totals.incomplete.filter((k) => ['kcal', 'protein', 'carbs', 'fat', 'fibre'].includes(k)).length > 0 && (
            <div className="note">Unknown in at least one ingredient (left unknown in the recipe): {totals.incomplete.filter((k) => ['kcal', 'protein', 'carbs', 'fat', 'fibre'].includes(k)).map((k) => nutrientMeta(k).label.toLowerCase()).join(', ')}</div>
          )}
          <details><summary className="small muted">All nutrients (whole batch)</summary><NutrientTable n={totals.nutrients} /></details>
        </div>
        <Field label="Notes"><textarea rows={2} value={notes} onChange={(ev) => setNotes(ev.target.value)} /></Field>
        {recipe && (
          <button className="btn danger" onClick={async () => {
            if (!confirm(`Delete recipe “${recipe.name}”? Diary entries keep their stored values.`)) return;
            await store.del('recipes', recipe.id); pop(); toast('Recipe deleted');
          }}><Icon name="trash" /> Delete recipe</button>
        )}
        <p className="tiny muted">Nutrients are summed from the ingredients, then each logged portion gets its share of the finished batch weight. Editing the recipe later never changes past diary entries.</p>
      </div>
    </Sheet>
  );
}

export { recipeSnapshot };

/** A saved meal: several foods eaten together, each with its own adjustable amount. */
export function MealEditor({ meal }: { meal?: SavedMeal }) {
  const { push, pop } = useSheets();
  const toast = useToast();
  const e = useEnergy();
  const [name, setName] = useState(meal?.name ?? '');
  const [items, setItems] = useState<SavedMealItem[]>(meal?.items ?? []);
  const kcal = items.reduce((s, it) => s + (portionNutrients(it.snapshot, it.amount, it.unit)?.kcal ?? 0), 0);
  return (
    <Sheet title={meal ? 'Edit meal' : 'New saved meal'}
      footer={<button className="btn primary block" disabled={!name.trim() || !items.length} onClick={async () => {
        await saveMeal(name.trim(), items, meal?.id); pop(); toast('Meal saved');
      }}>Save meal · {e.text(kcal)}</button>}>
      <div className="stack">
        <Field label="Name"><input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="e.g. Chicken, rice & yoghurt" autoFocus={!meal} /></Field>
        <div className="list">
          {items.map((it, i) => (
            <div className="item" key={i}>
              <div className="grow" style={{ minWidth: 0 }}><div className="t ellipsis">{it.snapshot.name}</div></div>
              <div style={{ width: 84 }}><NumInput value={numStr(it.amount)} onChange={(v) => setItems((s) => s.map((x, j) => (j === i ? { ...x, amount: parseNum(v) ?? 0 } : x)))} ariaLabel={`${it.snapshot.name} amount`} /></div>
              <div className="small muted" style={{ width: 40 }}>{unitLabel(it.snapshot, it.unit, it.amount)}</div>
              <button className="iconbtn" aria-label={`Remove ${it.snapshot.name}`} onClick={() => setItems((s) => s.filter((_, j) => j !== i))}><Icon name="close" /></button>
            </div>
          ))}
        </div>
        <button className="btn block" onClick={() => push(<LogSheet date={today()} meal="lunch" mode="pick" title="Add item"
          onPick={(p) => setItems((s) => [...s, { kind: p.kind, foodId: p.foodId, recipeId: p.recipeId, snapshot: p.snapshot, amount: p.amount, unit: p.unit }])} />)}>
          <Icon name="plus" /> Add food
        </button>
        {meal && <button className="btn danger" onClick={async () => { await store.del('meals', meal.id); pop(); toast('Meal deleted'); }}><Icon name="trash" /> Delete meal</button>}
        <p className="tiny muted">Tip: you can also save any meal straight from Today with the ••• menu on the meal.</p>
      </div>
    </Sheet>
  );
}
