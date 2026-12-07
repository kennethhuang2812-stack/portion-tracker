/**
 * Photo recognition via the Claude API (vision + structured outputs).
 * Loaded lazily so the SDK only downloads when a photo is analysed.
 * The user's own API key is stored on-device and sent only to api.anthropic.com.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { LABEL_SCHEMA_TEXT, MEAL_PROMPT, LABEL_PROMPT, type LabelReading, type MealReading } from './vision';

export const MODEL = 'claude-opus-5-5';

const MealSchema = z.object({
  is_food: z.boolean().describe('false if the photo does not show food or drink'),
  summary: z.string().describe('one short sentence describing the meal'),
  items: z.array(z.object({
    name: z.string().describe('plain name, e.g. "white rice"'),
    search_terms: z.string().describe('generic database-style name, e.g. "Rice, white, boiled"'),
    preparation: z.string().nullable().describe('cooked/boiled/grilled/fried/raw etc., or null'),
    estimated_grams: z.number().describe('best estimate of the edible weight in grams on the plate'),
    confidence: z.enum(['low', 'medium', 'high']),
    kcal_per_100g: z.number().nullable(),
    protein_per_100g: z.number().nullable(),
    carbs_per_100g: z.number().nullable(),
    fat_per_100g: z.number().nullable(),
    fibre_per_100g: z.number().nullable(),
    notes: z.string().nullable().describe('hidden ingredients, sauces or oil that affect the estimate'),
  })),
});

const n = () => z.number().nullable();
const LabelSchema = z.object({
  is_label: z.boolean().describe('false if no nutrition information panel is readable'),
  product_name: z.string().nullable(),
  brand: z.string().nullable(),
  barcode: z.string().nullable().describe('digits only, if a barcode number is visible'),
  basis: z.enum(['per_100g', 'per_100ml', 'per_serving']).describe(LABEL_SCHEMA_TEXT),
  energy_value: n(),
  energy_unit: z.enum(['kJ', 'kcal']),
  protein_g: n(), fat_g: n(), sat_fat_g: n(), carbs_g: n(), sugars_g: n(), fibre_g: n(), sodium_mg: n(),
  serving_size: n(),
  serving_unit: z.enum(['g', 'mL']).nullable(),
  serving_label: z.string().nullable().describe('e.g. "1 tub", "2 slices"'),
  unreadable: z.array(z.string()).describe('fields that were present but could not be read reliably'),
});

export class VisionError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'rate' | 'offline' | 'refusal' | 'notfood' | 'other') { super(message); }
}

function client(apiKey: string) {
  // Single-user, local-first app: the key belongs to the person using this device.
  return new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 90_000 });
}

async function run<T extends z.ZodType>(apiKey: string, schema: T, prompt: string, image: { data: string; mediaType: 'image/jpeg' | 'image/png' }): Promise<z.infer<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new VisionError('You’re offline. Photo recognition needs a connection.', 'offline');
  try {
    const res = await client(apiKey).beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(schema) },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
          { type: 'text', text: prompt },
        ],
      }],
    });
    if (res.stop_reason === 'refusal') throw new VisionError('Claude declined to analyse this image.', 'refusal');
    if (!res.parsed_output) throw new VisionError('Couldn’t read a result from the photo. Try again with a clearer shot.', 'other');
    return res.parsed_output as z.infer<T>;
  } catch (e) {
    if (e instanceof VisionError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new VisionError('Your Anthropic API key was rejected. Check it in Settings.', 'auth');
    if (e instanceof Anthropic.RateLimitError) throw new VisionError('Rate limited by the API — wait a moment and try again.', 'rate');
    if (e instanceof Anthropic.APIConnectionError) throw new VisionError('Couldn’t reach the Claude API. Check your connection.', 'offline');
    if (e instanceof Anthropic.APIError) throw new VisionError(`Claude API error ${e.status ?? ''}: ${e.message}`, 'other');
    throw new VisionError(String((e as Error)?.message ?? e), 'other');
  }
}

export function analyseMeal(apiKey: string, image: { data: string; mediaType: 'image/jpeg' | 'image/png' }, hint?: string): Promise<MealReading> {
  return run(apiKey, MealSchema, MEAL_PROMPT + (hint?.trim() ? `\n\nThe user adds: "${hint.trim()}"` : ''), image) as Promise<MealReading>;
}

export function readLabel(apiKey: string, image: { data: string; mediaType: 'image/jpeg' | 'image/png' }): Promise<LabelReading> {
  return run(apiKey, LabelSchema, LABEL_PROMPT, image) as Promise<LabelReading>;
}
