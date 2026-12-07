import { afterEach, describe, expect, it, vi } from 'vitest';
import { afcdToFood } from '../lib/afcd';
import { foodFromLabel } from '../lib/foods';
import { basisFactor, portionNutrients } from '../lib/portion';
import { estimateFood, labelToInput, matchFood, type LabelReading, type MealItemReading } from '../lib/vision';

const afcd = [
  afcdToFood({ id: 'F007682', name: 'Rice, white, uncooked', per: 'g100', n: { kj: 1422, protein: 7 } }),
  afcdToFood({ id: 'F007661', name: 'Rice, white, boiled or rice cooker, no added salt', per: 'g100', n: { kj: 659, protein: 3.1 } }),
  afcdToFood({ id: 'F002110', name: 'Chicken, breast, lean flesh, grilled', per: 'g100', n: { kj: 690, protein: 31 } }),
  afcdToFood({ id: 'F000001', name: 'Milk, cow, fluid, regular fat', per: 'mL100', n: { kj: 268, protein: 3.4 } }),
];

const item = (p: Partial<MealItemReading>): MealItemReading => ({
  name: 'x', search_terms: 'x', preparation: null, estimated_grams: 100, confidence: 'medium',
  kcal_per_100g: null, protein_per_100g: null, carbs_per_100g: null, fat_per_100g: null, fibre_per_100g: null, notes: null, ...p,
});

describe('photo meal recognition → foods', () => {
  it('matches a recognised item to the AFCD food with the same preparation', () => {
    const f = matchFood(item({ name: 'white rice', search_terms: 'Rice, white, boiled', preparation: 'boiled' }), [], afcd);
    expect(f?.name).toMatch(/boiled/);
    expect(portionNutrients(f!, 180, 'g')?.protein).toBeCloseTo(5.58, 2);
  });

  it('prefers the user’s own foods over generic ones', () => {
    const mine = [foodFromLabel({ name: 'Rice, white, boiled (my brand)', basis: 'g100', energyUnit: 'kcal', energy: 130, values: { protein: 2.7 } })];
    expect(matchFood(item({ name: 'rice', search_terms: 'Rice, white, boiled' }), mine, afcd)?.source).toBe('user');
  });

  it('never matches a per-100 mL food for a gram estimate without density', () => {
    expect(matchFood(item({ name: 'milk', search_terms: 'Milk, cow, fluid' }), [], afcd)).toBeUndefined();
  });

  it('falls back to a labelled AI estimate, keeping unknowns unknown', () => {
    const f = estimateFood(item({ name: 'laksa', kcal_per_100g: 110, protein_per_100g: 5 }))!;
    expect(f.source).toBe('ai');
    expect(f.nutrients).toEqual({ kcal: 110, protein: 5 });
    expect(portionNutrients(f, 450, 'g')).toEqual({ kcal: 495, protein: 22.5 });
    expect(estimateFood(item({ name: 'mystery' }))).toBeUndefined();
  });
});

describe('photo of a nutrition label → label form', () => {
  const reading: LabelReading = {
    is_label: true, product_name: 'Oat milk', brand: 'Brand', barcode: '9 300000 000017', basis: 'per_100ml',
    energy_value: 255, energy_unit: 'kJ', protein_g: 1, fat_g: 3, sat_fat_g: 0.3, carbs_g: 6.6, sugars_g: 4, fibre_g: null, sodium_mg: 95,
    serving_size: 250, serving_unit: 'mL', serving_label: '1 cup', unreadable: ['fibre'],
  };
  it('copies values as printed, per 100 mL, without inventing grams', () => {
    const input = labelToInput(reading);
    expect(input.basis).toBe('mL100');
    expect(input.barcode).toBe('9300000000017');
    expect(input.values.fibre).toBeUndefined();
    const f = foodFromLabel(input);
    expect(f.label?.energy).toBe(255);
    expect(f.label?.energyUnit).toBe('kJ');
    expect(portionNutrients(f, 1, 'serving')?.protein).toBe(2.5);
    expect(basisFactor(f, 100, 'g')).toBeNull();
  });
  it('a scanned barcode overrides the one read from the photo', () => {
    expect(labelToInput(reading, '123456789').barcode).toBe('123456789');
  });
});

describe('Claude API request', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('sends the photo with a structured-output request and parses the reply', async () => {
    const reply = { is_food: true, summary: 'Rice and chicken', items: [item({ name: 'rice', search_terms: 'Rice, white, boiled', estimated_grams: 180 })] };
    let body: Record<string, unknown> = {};
    let url = '';
    let headers: Headers = new Headers();
    vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit) => {
      url = String(u); body = JSON.parse(String(init.body)); headers = new Headers(init.headers);
      return new Response(JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(reply) }],
        usage: { input_tokens: 1, output_tokens: 1 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const { analyseMeal } = await import('../lib/claude');
    const out = await analyseMeal('sk-ant-test', { data: 'AAAA', mediaType: 'image/jpeg' }, 'cooked in oil');
    expect(out.items[0].estimated_grams).toBe(180);
    expect(url).toContain('api.anthropic.com/v1/messages');
    expect(headers.get('authorization')).toBe('Bearer sk-ant-test');
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(body.model).toBe('claude-opus-5-5');
    const msg = (body.messages as { content: { type: string; source?: { data: string } }[] }[])[0];
    expect(msg.content[0]).toMatchObject({ type: 'image', source: { data: 'AAAA' } });
    expect(JSON.stringify(body)).toContain('cooked in oil');
    expect((body.output_config as { format: { type: string } }).format.type).toBe('json_schema');
  });

  it('maps a rejected key to a clear error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } })));
    const { analyseMeal, VisionError } = await import('../lib/claude');
    await expect(analyseMeal('sk-bad', { data: 'AAAA', mediaType: 'image/jpeg' })).rejects.toBeInstanceOf(VisionError);
    await expect(analyseMeal('sk-bad', { data: 'AAAA', mediaType: 'image/jpeg' })).rejects.toThrow(/rejected/);
  });
});
