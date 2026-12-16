# Daily recipe ideas — how to add them

The app's **Foods → Ideas** tab reads `public/data/ideas.json`. A scheduled task adds **two new recipes every morning**. These are the rules for that task (and for anyone adding ideas by hand).

## Who they're for
- An Australian lifter who trains about six days a week and wants **high protein and high fibre**. Daily targets are roughly 3,200 kcal, 210 g protein, 410 g carbs, 80 g fat and 35 g fibre.
- Aim for **≥ 35 g protein and ≥ 8 g fibre per serving** for a main meal. A breakfast or snack should get at least 25 g protein and 6 g fibre.
- Practical recipes: Australian supermarket ingredients, metric units (g, mL, °C), and 60 minutes or less unless it's a batch or meal-prep recipe.

## Steps
1. Read the existing titles in `public/data/ideas.json`. **Don't repeat** a dish or a near-duplicate. Vary the meal (breakfast, lunch, dinner, snack), protein source (chicken, beef, fish, eggs, dairy, legumes, tofu…) and cuisine.
2. Search the web for what people are cooking now: recent high-protein or high-fibre recipes and trends, dietitian sites, Australian sites. Use 1–3 sources per idea.
3. **Write the recipe in your own words.** Don't copy a recipe's text, and list the pages in `sources` (https only).
4. Find an AFCD id for every ingredient: `python3 scripts/find_afcd.py "chicken breast" "rolled oats"`. Pick the form used in the recipe, raw or dry where you weigh it that way. The `g` value is grams for the whole recipe (mL for a `-ml` id). Seasonings may have no `afcd`. At least 60% of ingredients must have AFCD data. If AFCD lacks something (e.g. Greek yoghurt), use the closest honest AFCD item and say so in `text`, or leave the ingredient without `afcd`.
5. Append two objects to `ideas` with the fields below. `added` is today's date in Australia/Sydney (YYYY-MM-DD).
6. Run `npm test` (it validates the file and checks real protein/fibre per serving) and `npm run build`. Check per-serving macros with a quick script and adjust portions so each idea meets the targets above.
7. Commit (`Add recipe ideas for YYYY-MM-DD: <title>; <title>`) and push to `main`. The deploy workflow publishes it.

## Fields
```json
{
  "id": "lowercase-kebab-unique",
  "added": "YYYY-MM-DD",
  "title": "…",
  "why": "1–2 sentences: why it's good for protein/fibre",
  "servings": 4,
  "minutes": 40,
  "tags": ["dinner", "meal prep", "high fibre", "vegetarian", "breakfast", "lunch", "snack", "no cook", "air fryer", "slow cooker"],
  "ingredients": [{ "text": "800 g chicken breast, raw", "afcd": "F002594", "g": 800 }, { "text": "Salt and pepper" }],
  "steps": ["…"],
  "sources": [{ "name": "Site – Recipe name", "url": "https://…" }]
}
```
Reuse existing tag names where they fit.
