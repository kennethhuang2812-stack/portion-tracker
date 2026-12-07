import * as store from './db';
import { kjToKcal } from './nutrients';
import { lookupBarcode, LookupError } from './off';
import type { Basis, Food, Nutrients, ServingDef } from './types';

export interface LabelInput {
  id?: string;
  name: string;
  brand?: string;
  preparation?: string;
  barcode?: string;
  basis: Basis;
  energyUnit: 'kJ' | 'kcal';
  energy?: number;
  /** other nutrient values as printed, per basis (sodium in mg) */
  values: Nutrients;
  serving?: ServingDef;
  units?: ServingDef[];
  density?: number;
}

/** Build a food from a package label, preserving the original values. */
export function foodFromLabel(input: LabelInput, prev?: Food): Food {
  const nutrients: Nutrients = {};
  for (const [k, v] of Object.entries(input.values)) {
    if (k !== 'kcal' && typeof v === 'number' && Number.isFinite(v)) nutrients[k as keyof Nutrients] = v;
  }
  if (input.energy !== undefined && Number.isFinite(input.energy)) {
    nutrients.kcal = input.energyUnit === 'kJ' ? Math.round(kjToKcal(input.energy) * 100) / 100 : input.energy;
  }
  const now = Date.now();
  const barcodes = new Set(prev?.barcodes ?? []);
  if (input.barcode?.trim()) barcodes.add(input.barcode.trim());
  const basisText = input.basis === 'g100' ? 'per 100 g' : input.basis === 'mL100' ? 'per 100 mL'
    : `per serving${input.serving?.g ? ` (${input.serving.g} g)` : input.serving?.mL ? ` (${input.serving.mL} mL)` : ''}`;
  return {
    id: input.id ?? prev?.id ?? store.uid(),
    name: input.name.trim(),
    brand: input.brand?.trim() || undefined,
    preparation: input.preparation?.trim() || undefined,
    source: prev?.source === 'off' ? 'off' : 'user',
    sourceRef: prev?.sourceRef,
    barcodes: barcodes.size ? [...barcodes] : undefined,
    per: input.basis,
    nutrients,
    serving: input.serving && (input.serving.g || input.serving.mL || input.basis === 'serving') ? input.serving : undefined,
    units: input.units?.filter((u) => u.label && (u.g || u.mL)),
    density: input.density && input.density > 0 ? input.density : undefined,
    label: { energyUnit: input.energyUnit, energy: input.energy, basis: input.basis, basisText, values: { ...input.values } },
    favourite: prev?.favourite,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
}

export async function saveUserFood(food: Food) {
  await store.put('foods', { ...food, updatedAt: Date.now() });
}

export type BarcodeResult =
  | { status: 'local'; food: Food }
  | { status: 'online'; food: Food }
  | { status: 'missing'; code: string; reason: 'notfound' | 'offline' | 'network'; message: string };

/** Local foods first (works offline), then Open Food Facts. Online hits are saved locally. */
export async function resolveBarcode(code: string, lookup = lookupBarcode): Promise<BarcodeResult> {
  const c = code.trim();
  const local = await store.foodByBarcode(c);
  if (local) return { status: 'local', food: local };
  try {
    const food = await lookup(c);
    await store.put('foods', food);
    return { status: 'online', food };
  } catch (e) {
    const err = e instanceof LookupError ? e : new LookupError(String(e), 'network');
    return { status: 'missing', code: c, reason: err.kind, message: err.message };
  }
}
