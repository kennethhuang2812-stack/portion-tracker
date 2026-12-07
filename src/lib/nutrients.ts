import type { NutrientKey, Nutrients } from './types';

export const KJ_PER_KCAL = 4.184;
export const kjToKcal = (kj: number) => kj / KJ_PER_KCAL;
export const kcalToKj = (kcal: number) => kcal * KJ_PER_KCAL;

export interface NutrientMeta { key: NutrientKey; label: string; unit: string; group: 'macro' | 'detail' }

export const NUTRIENTS: NutrientMeta[] = [
  { key: 'kcal', label: 'Energy', unit: 'kcal', group: 'macro' },
  { key: 'protein', label: 'Protein', unit: 'g', group: 'macro' },
  { key: 'carbs', label: 'Carbohydrate', unit: 'g', group: 'macro' },
  { key: 'fat', label: 'Fat', unit: 'g', group: 'macro' },
  { key: 'fibre', label: 'Fibre', unit: 'g', group: 'macro' },
  { key: 'sugars', label: 'Sugars', unit: 'g', group: 'detail' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', group: 'detail' },
  { key: 'sodium', label: 'Sodium', unit: 'mg', group: 'detail' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', group: 'detail' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', group: 'detail' },
  { key: 'iron', label: 'Iron', unit: 'mg', group: 'detail' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', group: 'detail' },
  { key: 'zinc', label: 'Zinc', unit: 'mg', group: 'detail' },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', group: 'detail' },
  { key: 'b12', label: 'Vitamin B12', unit: 'µg', group: 'detail' },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', group: 'detail' },
  { key: 'caffeine', label: 'Caffeine', unit: 'mg', group: 'detail' },
  { key: 'alcohol', label: 'Alcohol', unit: 'g', group: 'detail' },
];
export const NUTRIENT_KEYS = NUTRIENTS.map((n) => n.key);
export const nutrientMeta = (k: NutrientKey) => NUTRIENTS.find((n) => n.key === k)!;

const round = (v: number, dp = 4) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Multiply every KNOWN nutrient by factor; unknowns stay unknown. */
export function scale(n: Nutrients, factor: number): Nutrients {
  const out: Nutrients = {};
  for (const k of NUTRIENT_KEYS) {
    const v = n[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = round(v * factor);
  }
  return out;
}

export interface Totals {
  sum: Nutrients;
  /** number of items that did not report each nutrient */
  missing: Partial<Record<NutrientKey, number>>;
  count: number;
}

/** Sum nutrients across items, counting how many items have each nutrient unknown. */
export function total(items: Nutrients[]): Totals {
  const sum: Nutrients = {};
  const missing: Partial<Record<NutrientKey, number>> = {};
  for (const n of items) {
    for (const k of NUTRIENT_KEYS) {
      const v = n[k];
      if (typeof v === 'number' && Number.isFinite(v)) sum[k] = round((sum[k] ?? 0) + v);
      else missing[k] = (missing[k] ?? 0) + 1;
    }
  }
  // a nutrient with no known value at all, but items present, has sum 0 known + missing count
  for (const k of NUTRIENT_KEYS) if (sum[k] === undefined && items.length) sum[k] = 0;
  return { sum, missing, count: items.length };
}

/** Sum for ingredients in a recipe: an unknown in any ingredient makes the total for that nutrient "partial". */
export function addKnown(a: Nutrients, b: Nutrients): Nutrients {
  const out: Nutrients = { ...a };
  for (const k of NUTRIENT_KEYS) {
    const v = b[k];
    if (typeof v === 'number') out[k] = round((out[k] ?? 0) + v);
  }
  return out;
}

export function fmt(v: number | undefined, dp = 0): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  const r = Math.round(v * 10 ** dp) / 10 ** dp;
  return r.toLocaleString('en-AU', { maximumFractionDigits: dp, minimumFractionDigits: 0 });
}

/** Grams display: 1 dp under 10, otherwise whole. */
export const fmtG = (v: number | undefined) => fmt(v, v !== undefined && Math.abs(v) < 10 ? 1 : 0);

export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.');
  if (t === '') return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
}
