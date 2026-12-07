import { scale } from './nutrients';
import type { Food, FoodSnapshot, Nutrients, QtyUnit } from './types';

type Portionable = Pick<Food, 'per' | 'nutrients' | 'serving' | 'units' | 'density'>;

interface Qty { g?: number; mL?: number; servings?: number }

function resolve(food: Portionable, amount: number, unit: QtyUnit): Qty {
  const q: Qty = {};
  if (unit === 'g') q.g = amount;
  else if (unit === 'mL') q.mL = amount;
  else if (unit === 'serving') q.servings = amount;
  else if (unit.startsWith('unit:')) {
    const u = food.units?.[Number(unit.slice(5))];
    if (u?.g !== undefined) q.g = u.g * amount;
    if (u?.mL !== undefined) q.mL = u.mL * amount;
  }
  if (q.servings !== undefined && food.serving) {
    if (food.serving.g !== undefined) q.g = food.serving.g * q.servings;
    if (food.serving.mL !== undefined) q.mL = food.serving.mL * q.servings;
  }
  // g <-> mL only with a KNOWN density
  if (food.density && food.density > 0) {
    if (q.g === undefined && q.mL !== undefined) q.g = q.mL * food.density;
    if (q.mL === undefined && q.g !== undefined) q.mL = q.g / food.density;
  }
  return q;
}

/**
 * How many "basis units" the quantity represents (e.g. 1.75 for 175 g of a per-100 g food).
 * Returns null when the quantity can't be converted without an assumption.
 */
export function basisFactor(food: Portionable, amount: number, unit: QtyUnit): number | null {
  if (!(amount >= 0)) return null;
  const q = resolve(food, amount, unit);
  switch (food.per) {
    case 'g100':
      return q.g !== undefined ? q.g / 100 : null;
    case 'mL100':
      return q.mL !== undefined ? q.mL / 100 : null;
    case 'serving': {
      if (q.servings !== undefined) return q.servings;
      const s = food.serving;
      if (s?.g && q.g !== undefined) return q.g / s.g;
      if (s?.mL && q.mL !== undefined) return q.mL / s.mL;
      return null;
    }
  }
}

export function portionNutrients(food: Portionable, amount: number, unit: QtyUnit): Nutrients | null {
  const f = basisFactor(food, amount, unit);
  return f === null ? null : scale(food.nutrients, f);
}

export interface UnitOption { unit: QtyUnit; label: string }

/** Units this food can be logged in without assumptions. */
export function unitOptions(food: Portionable): UnitOption[] {
  const opts: UnitOption[] = [];
  const add = (unit: QtyUnit, label: string) => {
    if (basisFactor(food, 1, unit) !== null) opts.push({ unit, label });
  };
  add('g', 'g');
  add('mL', 'mL');
  if (food.serving || food.per === 'serving') add('serving', servingLabel(food));
  food.units?.forEach((u, i) => add(`unit:${i}`, u.label));
  return opts;
}

export function servingLabel(food: Pick<Food, 'serving'>): string {
  const s = food.serving;
  if (!s) return 'serving';
  const size = s.g ? `${s.g} g` : s.mL ? `${s.mL} mL` : '';
  return size ? `${s.label || 'serving'} (${size})` : s.label || 'serving';
}

export function unitLabel(food: Pick<Food, 'serving' | 'units'>, unit: QtyUnit, amount?: number): string {
  if (unit === 'g' || unit === 'mL') return unit;
  if (unit === 'serving') {
    const base = food.serving?.label || 'serving';
    return amount !== undefined && amount !== 1 && base === 'serving' ? 'servings' : base;
  }
  if (unit.startsWith('unit:')) return food.units?.[Number(unit.slice(5))]?.label ?? 'unit';
  return unit;
}

export function basisText(food: Pick<Food, 'per' | 'serving'>): string {
  if (food.per === 'g100') return 'per 100 g';
  if (food.per === 'mL100') return 'per 100 mL';
  return `per ${servingLabel(food)}`;
}

/** Sensible default amount/unit when logging a food for the first time. */
export function defaultPortion(food: Portionable): { amount: number; unit: QtyUnit } {
  if (food.per === 'serving' || food.serving) return { amount: 1, unit: 'serving' };
  if (food.per === 'mL100') return { amount: 100, unit: 'mL' };
  return { amount: 100, unit: 'g' };
}

export function snapshotOf(food: Food): FoodSnapshot {
  const { name, brand, preparation, source, sourceRef, per, nutrients, serving, units, density, updatedAt } = food;
  return structuredClone({ name, brand, preparation, source, sourceRef, per, nutrients, serving, units, density, updatedAt });
}
