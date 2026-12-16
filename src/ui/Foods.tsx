import { useEffect, useState } from 'react';
import { loadAfcd } from '../lib/afcd';
import * as store from '../lib/db';
import { logFood, logRecipe } from '../lib/diary';
import { fmt } from '../lib/nutrients';
import { snapshotOf } from '../lib/portion';
import { recipeSnapshot, recipeTotals } from '../lib/recipes';
import { searchFoods } from '../lib/search';
import type { Food, Meal, Recipe, SavedMeal } from '../lib/types';
import { MEAL_LABEL } from '../lib/types';
import { Icon, useEnergy, useLive, useSheets, useToast } from './core';
import { FoodDetail, FoodEditor, FoodMeta, MacroLine, PortionSheet } from './food';
import { SavedMealLogSheet, ScanSheet } from './log';
import { IdeasList } from './ideas';
import { MealEditor, RecipeEditor } from './recipes';

type Seg = 'foods' | 'recipes' | 'meals' | 'ideas';

export function Foods({ date, meal }: { date: string; meal: Meal }) {
  const [seg, setSeg] = useState<Seg>('foods');
  const [q, setQ] = useState('');
  const { push, closeAll } = useSheets();
  const toast = useToast();
  const e = useEnergy();
  const [mine] = useLive(() => store.all('foods'), [], [] as Food[]);
  const [recipes] = useLive(() => store.all('recipes'), [], [] as Recipe[]);
  const [meals] = useLive(() => store.all('meals'), [], [] as SavedMeal[]);
  const [afcd, setAfcd] = useState<Food[]>([]);

  useEffect(() => {
    let alive = true;
    if (seg !== 'foods' || q.trim().length < 2) { setAfcd([]); return; }
    loadAfcd().then((all) => alive && setAfcd(searchFoods(all, q, 30))).catch(() => {});
    return () => { alive = false; };
  }, [q, seg]);

  const logFoodFlow = (f: Food) => push(
    <PortionSheet snapshot={{ ...snapshotOf(f), barcodes: f.barcodes }} meal={meal} confirmLabel="Add to diary"
      onConfirm={async (a, u, m) => { await logFood(f, date, m, a, u); closeAll(); toast(`Added ${f.name} to ${MEAL_LABEL[m]}`); }} />,
  );
  const logRecipeFlow = (r: Recipe) => push(
    <PortionSheet snapshot={recipeSnapshot(r)} unit={r.cookedWeightG ? 'g' : 'serving'} meal={meal} confirmLabel="Add to diary"
      onConfirm={async (a, u, m) => { await logRecipe(r, date, m, a, u); closeAll(); toast(`Added ${r.name} to ${MEAL_LABEL[m]}`); }} />,
  );

  const myFoods = (q.trim() ? searchFoods(mine, q, 100) : [...mine].sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || a.name.localeCompare(b.name)))
    .filter((f) => f.source !== 'afcd' || f.favourite || q.trim());
  const afcdOnly = afcd.filter((a) => !mine.some((m) => m.id === a.id));

  return (
    <div className="screen no-actions">
      <h1 style={{ margin: '6px 0 12px' }}>Foods</h1>
      <div className="seg" role="tablist">
        {(['foods', 'recipes', 'meals', 'ideas'] as Seg[]).map((s) => (
          <button key={s} role="tab" aria-pressed={seg === s} aria-selected={seg === s} onClick={() => setSeg(s)}>
            {s === 'foods' ? 'Foods' : s === 'recipes' ? 'Recipes' : s === 'meals' ? 'Meals' : 'Ideas'}
          </button>
        ))}
      </div>

      {seg === 'foods' && <>
        <div className="stack" style={{ marginTop: 12 }}>
          <input type="search" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search my foods and AFCD" aria-label="Search foods" />
          <div className="row">
            <button className="btn grow" onClick={() => push(<FoodEditor prefillName={q} />)}><Icon name="plus" /> New from label</button>
            <button className="btn grow" onClick={() => push(<ScanSheet date={date} meal={meal} />)}><Icon name="scan" /> Scan</button>
          </div>
        </div>
        <div className="section-title">My foods {myFoods.length ? `(${myFoods.length})` : ''}</div>
        {myFoods.length === 0 && <p className="muted small">Foods you create, scan or log are kept here on this device.</p>}
        <div className="list">
          {myFoods.map((f) => (
            <button key={f.id} className="item" onClick={() => push(<FoodDetail food={f} onLog={logFoodFlow} />)}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="t">{f.favourite ? '★ ' : ''}{f.name}</div>
                <FoodMeta f={f} />
                <MacroLine n={f.nutrients} />
              </div>
            </button>
          ))}
        </div>
        {afcdOnly.length > 0 && <>
          <div className="section-title">Generic foods · AFCD</div>
          <div className="list">
            {afcdOnly.map((f) => (
              <button key={f.id} className="item" onClick={() => push(<FoodDetail food={f} onLog={logFoodFlow} />)}>
                <div className="grow" style={{ minWidth: 0 }}><div className="t">{f.name}</div><FoodMeta f={f} /><MacroLine n={f.nutrients} /></div>
              </button>
            ))}
          </div>
        </>}
      </>}

      {seg === 'recipes' && <>
        <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => push(<RecipeEditor />)}><Icon name="plus" /> New recipe</button>
        <p className="small muted">Recipes are for mixed dishes like a curry or a meal-prep batch: weigh the ingredients, weigh the cooked batch, log portions in grams or servings.</p>
        <div className="list">
          {recipes.sort((a, b) => a.name.localeCompare(b.name)).map((r) => {
            const t = recipeTotals(r);
            return (
              <div key={r.id} className="item">
                <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => push(<RecipeEditor recipe={r} />)}>
                  <div className="t">{r.name}</div>
                  <div className="small muted">{r.ingredients.length} ingredients · {e.text(t.nutrients.kcal)} batch{r.cookedWeightG ? ` · ${fmt(r.cookedWeightG)} g cooked` : ''}</div>
                </button>
                <button className="btn" onClick={() => logRecipeFlow(r)}>Log</button>
              </div>
            );
          })}
        </div>
      </>}

      {seg === 'ideas' && <IdeasList />}

      {seg === 'meals' && <>
        <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => push(<MealEditor />)}><Icon name="plus" /> New saved meal</button>
        <p className="small muted">Saved meals are foods you eat together (e.g. chicken, rice and yoghurt). Each item keeps its own amount.</p>
        <div className="list">
          {meals.sort((a, b) => a.name.localeCompare(b.name)).map((m) => (
            <div key={m.id} className="item">
              <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, minWidth: 0 }} onClick={() => push(<MealEditor meal={m} />)}>
                <div className="t">{m.name}</div>
                <div className="small muted ellipsis">{m.items.map((i) => i.snapshot.name).join(', ')}</div>
              </button>
              <button className="btn" onClick={() => push(<SavedMealLogSheet meal={m} date={date} slot={meal} />)}>Log</button>
            </div>
          ))}
        </div>
      </>}
    </div>
  );
}
