import { NUTRIENT_KEYS, scale } from './nutrients';
import { portionNutrients } from './portion';
import type { FoodSnapshot, NutrientKey, Nutrients, Recipe } from './types';

export interface RecipeTotals {
  nutrients: Nutrients;
  /** nutrients that at least one ingredient doesn't report (left unknown in the recipe) */
  incomplete: NutrientKey[];
  /** ingredients that can't be converted at the chosen unit */
  invalid: number[];
  rawWeightG?: number;
}

/** Sum the nutrients of every weighed ingredient in the batch. */
export function recipeTotals(recipe: Pick<Recipe, 'ingredients'>): RecipeTotals {
  const sum: Nutrients = {};
  const lacking = new Set<NutrientKey>();
  const invalid: number[] = [];
  let rawWeight = 0;
  let rawKnown = true;
  recipe.ingredients.forEach((ing, i) => {
    const n = portionNutrients(ing.snapshot, ing.amount, ing.unit);
    if (!n) { invalid.push(i); return; }
    for (const k of NUTRIENT_KEYS) {
      if (typeof n[k] === 'number') sum[k] = (sum[k] ?? 0) + n[k]!;
      else lacking.add(k);
    }
    const g = ing.unit === 'g' ? ing.amount : undefined;
    if (g === undefined) rawKnown = false; else rawWeight += g;
  });
  const nutrients: Nutrients = {};
  for (const k of NUTRIENT_KEYS) {
    if (!lacking.has(k) && sum[k] !== undefined) nutrients[k] = Math.round(sum[k]! * 1e4) / 1e4;
  }
  return {
    nutrients,
    incomplete: [...lacking],
    invalid,
    rawWeightG: rawKnown && recipe.ingredients.length ? rawWeight : undefined,
  };
}

/**
 * Express a recipe as a loggable food. With a cooked batch weight the recipe is
 * "per 100 g of finished dish", so a portion is allocated by the fraction of the batch eaten.
 */
export function recipeSnapshot(recipe: Recipe): FoodSnapshot {
  const { nutrients } = recipeTotals(recipe);
  const base = { name: recipe.name, source: 'recipe' as const, sourceRef: recipe.id, updatedAt: recipe.updatedAt };
  if (recipe.cookedWeightG && recipe.cookedWeightG > 0) {
    return {
      ...base,
      preparation: 'cooked batch',
      per: 'g100',
      nutrients: scale(nutrients, 100 / recipe.cookedWeightG),
      serving: recipe.servings && recipe.servings > 0
        ? { label: 'serving', g: Math.round((recipe.cookedWeightG / recipe.servings) * 10) / 10 }
        : undefined,
    };
  }
  const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : 1;
  return {
    ...base,
    per: 'serving',
    nutrients: scale(nutrients, 1 / servings),
    serving: { label: recipe.servings ? 'serving' : 'whole batch' },
  };
}
