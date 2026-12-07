/** Pure helpers for photo recognition: prompts, result types, matching and conversion. No network here. */
import { searchFoods } from './search';
import type { Basis, Food, Nutrients, ServingDef } from './types';
import type { LabelInput } from './foods';
import { uid } from './db';

export interface MealItemReading {
  name: string;
  search_terms: string;
  preparation: string | null;
  estimated_grams: number;
  confidence: 'low' | 'medium' | 'high';
  kcal_per_100g: number | null;
  protein_per_100g: number | null;
  carbs_per_100g: number | null;
  fat_per_100g: number | null;
  fibre_per_100g: number | null;
  notes: string | null;
}
export interface MealReading { is_food: boolean; summary: string; items: MealItemReading[] }

export interface LabelReading {
  is_label: boolean;
  product_name: string | null;
  brand: string | null;
  barcode: string | null;
  basis: 'per_100g' | 'per_100ml' | 'per_serving';
  energy_value: number | null;
  energy_unit: 'kJ' | 'kcal';
  protein_g: number | null; fat_g: number | null; sat_fat_g: number | null; carbs_g: number | null;
  sugars_g: number | null; fibre_g: number | null; sodium_mg: number | null;
  serving_size: number | null;
  serving_unit: 'g' | 'mL' | null;
  serving_label: string | null;
  unreadable: string[];
}

export const MEAL_PROMPT = `You are helping someone in Australia log a meal in a calorie and protein tracker.
Identify each separate food or drink visible in the photo. List components separately when they would be weighed separately (e.g. rice, chicken, sauce, vegetables), but keep a mixed dish such as a curry or lasagne as one item.
For each item:
- estimated_grams: estimate the edible weight on the plate using visual cues (plate size ~26 cm, cutlery, hands, packaging). Round to a sensible number.
- search_terms: a generic name in the style of the Australian Food Composition Database, e.g. "Rice, white, boiled", "Chicken, breast, lean flesh, grilled", "Egg, chicken, whole, fried".
- preparation: how it appears to be cooked, or null.
- per-100 g values: your best typical values for that food as prepared, or null if you genuinely can't estimate.
- confidence: how sure you are about identification AND portion size.
- notes: anything that changes the numbers and can't be seen well (oil, butter, dressing, sugar in a drink).
Do not invent items that aren't visible. If the image does not show food or drink, set is_food to false and return no items.`;

export const LABEL_PROMPT = `Read the nutrition information panel (NIP) on this Australian/NZ food package.
Copy the numbers exactly as printed — do not convert units or calculate anything.
- Prefer the "per 100 g" or "per 100 mL" column; use "per serving" only if that is the only column.
- energy_value/energy_unit: the energy figure and unit as printed (usually kJ). If both kJ and Cal are printed, use kJ.
- sodium_mg in milligrams as printed.
- serving_size/serving_unit/serving_label: from "Serving size" (e.g. 170 g → 170, "g").
- Use null for anything not printed. List fields you could see but not read reliably in "unreadable".
If there is no readable nutrition panel, set is_label to false.`;

export const LABEL_SCHEMA_TEXT = 'Which column the numbers come from';

/** Pick the best local/AFCD match for a recognised item. Prefers the user's own foods, then AFCD. */
export function matchFood(item: Pick<MealItemReading, 'name' | 'search_terms' | 'preparation'>, mine: Food[], afcd: Food[]): Food | undefined {
  const queries = [item.search_terms, `${item.name} ${item.preparation ?? ''}`, item.name].filter((q) => q && q.trim());
  for (const pool of [mine, afcd]) {
    for (const q of queries) {
      const hits = searchFoods(pool, q, 5).filter((f) => f.per === 'g100' || f.serving?.g || f.density);
      if (hits.length) {
        // prefer a match whose preparation agrees with what was seen
        const prep = item.preparation?.toLowerCase();
        return (prep && hits.find((h) => h.name.toLowerCase().includes(prep))) || hits[0];
      }
    }
  }
  return undefined;
}

/** When nothing matches, keep Claude's per-100 g estimate as a clearly labelled AI-estimate food. */
export function estimateFood(item: MealItemReading): Food | undefined {
  const n: Nutrients = {};
  if (item.kcal_per_100g !== null) n.kcal = item.kcal_per_100g;
  if (item.protein_per_100g !== null) n.protein = item.protein_per_100g;
  if (item.carbs_per_100g !== null) n.carbs = item.carbs_per_100g;
  if (item.fat_per_100g !== null) n.fat = item.fat_per_100g;
  if (item.fibre_per_100g !== null) n.fibre = item.fibre_per_100g;
  if (n.kcal === undefined) return undefined;
  const now = Date.now();
  return {
    id: `ai:${uid()}`, name: cap(item.name), preparation: item.preparation ?? undefined, source: 'ai', per: 'g100',
    nutrients: n, createdAt: now, updatedAt: now,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turn a label reading into the label editor's input. Values stay exactly as printed. */
export function labelToInput(r: LabelReading, barcode?: string): Omit<LabelInput, 'name'> & { name: string } {
  const basis: Basis = r.basis === 'per_100ml' ? 'mL100' : r.basis === 'per_serving' ? 'serving' : 'g100';
  const values: Nutrients = {};
  const set = (k: keyof Nutrients, v: number | null) => { if (v !== null && Number.isFinite(v)) values[k] = v; };
  set('protein', r.protein_g); set('fat', r.fat_g); set('satFat', r.sat_fat_g); set('carbs', r.carbs_g);
  set('sugars', r.sugars_g); set('fibre', r.fibre_g); set('sodium', r.sodium_mg);
  let serving: ServingDef | undefined;
  if (r.serving_size) serving = { label: r.serving_label || 'serving', ...(r.serving_unit === 'mL' ? { mL: r.serving_size } : { g: r.serving_size }) };
  else if (basis === 'serving') serving = { label: r.serving_label || 'serving' };
  return {
    name: r.product_name ?? '', brand: r.brand ?? undefined, barcode: barcode || r.barcode?.replace(/\D/g, '') || undefined,
    basis, energyUnit: r.energy_unit, energy: r.energy_value ?? undefined, values, serving,
  };
}

/** Downscale a photo to keep uploads small (long edge ≤ 1568 px, JPEG). Browser only. */
export async function prepareImage(file: Blob, maxEdge = 1568): Promise<{ data: string; mediaType: 'image/jpeg'; preview: string }> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const url = canvas.toDataURL('image/jpeg', 0.85);
  return { data: url.slice(url.indexOf(',') + 1), mediaType: 'image/jpeg', preview: url };
}
