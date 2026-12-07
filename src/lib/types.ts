/** Nutrient amounts. A missing key means UNKNOWN, never zero. */
export type NutrientKey =
  | 'kcal' | 'protein' | 'carbs' | 'fat' | 'fibre' | 'sugars' | 'satFat' | 'sodium'
  | 'potassium' | 'calcium' | 'iron' | 'magnesium' | 'zinc' | 'vitC' | 'b12'
  | 'cholesterol' | 'caffeine' | 'alcohol';

export type Nutrients = Partial<Record<NutrientKey, number>>;

/** What the nutrient values of a food are expressed per. */
export type Basis = 'g100' | 'mL100' | 'serving';

export type FoodSource = 'user' | 'off' | 'afcd' | 'quick' | 'recipe' | 'ai';

export interface ServingDef {
  label: string;
  /** grams in one of this unit, if known */
  g?: number;
  /** millilitres in one of this unit, if known */
  mL?: number;
}

/** The values exactly as printed on a package label (preserved for reference). */
export interface OriginalLabel {
  energyUnit: 'kJ' | 'kcal';
  energy?: number;
  basis: Basis;
  /** e.g. "per 100 mL", "per serving (30 g)" */
  basisText?: string;
  values: Nutrients;
}

export interface Food {
  id: string;
  name: string;
  brand?: string;
  /** cooked / raw / dry / drained / prepared ... */
  preparation?: string;
  source: FoodSource;
  /** identifier at the source (AFCD key, OFF code) */
  sourceRef?: string;
  barcodes?: string[];
  per: Basis;
  /** nutrients per basis unit (per 100 g, per 100 mL, or per 1 serving). kcal always derived for display. */
  nutrients: Nutrients;
  /** the label serving, required for per-serving foods to be logged in g/mL */
  serving?: ServingDef;
  /** household units, e.g. 1 cup = 185 g */
  units?: ServingDef[];
  /** g per mL – only when known (label or database). Never assumed. */
  density?: number;
  label?: OriginalLabel;
  favourite?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Frozen copy of the food data used to calculate a diary entry. */
export type FoodSnapshot = Pick<Food,
  'name' | 'brand' | 'preparation' | 'source' | 'sourceRef' | 'per' | 'nutrients' | 'serving' | 'units' | 'density'
> & { updatedAt: number };

/** 'g' | 'mL' | 'serving' | 'unit:<index into units>' */
export type QtyUnit = string;

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snacks'];
export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snacks: 'Snacks',
};

export interface DiaryEntry {
  id: string;
  /** local date YYYY-MM-DD */
  date: string;
  meal: Meal;
  order: number;
  kind: 'food' | 'recipe' | 'quick';
  foodId?: string;
  recipeId?: string;
  snapshot: FoodSnapshot;
  amount: number;
  unit: QtyUnit;
  /** calculated nutrients stored with the entry */
  nutrients: Nutrients;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface RecipeIngredient {
  foodId?: string;
  snapshot: FoodSnapshot;
  amount: number;
  unit: QtyUnit;
}

export interface Recipe {
  id: string;
  name: string;
  ingredients: RecipeIngredient[];
  /** final cooked batch weight in grams */
  cookedWeightG?: number;
  /** number of servings the batch makes */
  servings?: number;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedMealItem {
  foodId?: string;
  recipeId?: string;
  kind: 'food' | 'recipe' | 'quick';
  snapshot: FoodSnapshot;
  amount: number;
  unit: QtyUnit;
}

export interface SavedMeal {
  id: string;
  name: string;
  items: SavedMealItem[];
  createdAt: number;
  updatedAt: number;
}

export type Goal = 'maintain' | 'gain' | 'lose';

export interface TargetPeriod {
  id: string;
  /** applies from this local date onward (until the next period) */
  from: string;
  goal: Goal;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fibre?: number;
  updatedAt: number;
}

export interface WeighIn {
  id: string;
  date: string;
  kg: number;
  createdAt: number;
}

export interface DayStatus {
  date: string;
  complete: boolean;
  updatedAt: number;
}

export type DayState = 'unlogged' | 'partial' | 'complete';
