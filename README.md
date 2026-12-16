# Portion — food & progress log

A local-first calorie, protein and nutrition tracker built for an iPhone in Australia.
No account and no server: your diary lives in your browser's IndexedDB. You can install it on the Home Screen, and it works offline after the first load.

- **Today**: energy and protein shown large, with carbs, fat and fibre against your own targets. Meals are grouped as breakfast, lunch, dinner and snacks. You can edit, move, copy, delete (with undo), and mark a day complete or reopen it.
- **Fast logging**: Repeat, Search, Scan and Quick add sit in a bar just above the tabs. Recent foods and saved meals appear before general results.
  - *Repeat yesterday's lunch in two taps*: tap **Repeat**, then tap **Yesterday · Lunch**. If that meal is still empty today, the meal card also shows a one-tap **Repeat yesterday** button.
  - Each repeated item is an independent copy. Tap the rice, change it to 220 g, and only today's entry changes.
- **Foods**:
  - Generic Australian foods from the AFCD.
  - Branded products and barcodes from Open Food Facts.
  - Your own foods entered from package labels (kJ or kcal, per 100 g, per 100 mL or per serving).
  - Recipes with a cooked batch weight, and saved meals.
- **Progress**:
  - Weigh-ins in kg, with a clearly labelled 7-day rolling average.
  - Average intake from *complete* days only, protein target hit rate, and a week-by-week table of intake beside the trend.
  - Plain-language notes on what data is missing.
- **Hevy link** (needs Hevy Pro): add your Hevy API key in Settings and Progress shows:
  - a 2-week check-in with weight trend, waist and main lifts side by side, plus the matching line of your plan
  - sessions, average minutes, working sets and volume per week
  - your most-trained lifts, with the latest best set and its change against a session 2+ weeks earlier

  The key stays on the device and is sent only to api.hevyapp.com. Portion only reads from Hevy.
- **Settings**: goal and targets with an effective date, kcal/kJ display, JSON backup and restore, CSV diary export, and data-source credits.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit/integration tests (vitest + fake-indexeddb)
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build (service worker active)
```

To try it on your iPhone from your computer, run `npm run dev -- --host`. Then open the shown LAN address in Safari.
Camera access needs HTTPS, so test scanning on the deployed site. Manual barcode entry works anywhere.

## Deploy to GitHub Pages

Live at **https://kennethhuang2812-stack.github.io/portion-tracker/**

Every push to `main` runs `.github/workflows/deploy.yml`, which:
1. installs dependencies and runs the tests
2. builds the app
3. publishes `dist/` to the `gh-pages` branch

GitHub Pages serves that branch (**Settings → Pages → Deploy from a branch → `gh-pages` / root**). Updates appear a minute or two after the push.

To install on iPhone, open the site in Safari and tap **Share → Add to Home Screen**.

The app works from any repository subpath without configuration:
- Vite builds with `base: './'`, so every asset URL is relative.
- Routing is hash-based (`#/today`, `#/foods`, and so on), so GitHub Pages never needs to resolve app routes. A copy of `index.html` is also written as `404.html`.
- `sw.js` is generated at build time with a precache list of every built file, using relative URLs. It is registered with the build's base as its scope.
- `manifest.webmanifest` uses relative `start_url` and `scope`.

### Offline behaviour

After one online visit, the service worker caches:
- the app shell
- the barcode scanner code
- the AFCD dataset (`data/afcd.json`, about 600 KB)

Diary entry, saved-food and recent search, AFCD search, recipes, saved meals and barcodes you saved earlier all work offline.
Open Food Facts lookups need a network connection. If a lookup fails, the barcode or search text you entered is kept, and you're offered manual label entry.

Updates: a new deploy produces a new service-worker version. It activates on the next launch, and old caches are deleted.

## Targets link

A link can open **Settings → Targets** with the numbers already filled in. Nothing is saved until you check them and tap **Save**, and the targets apply from today unless you change the date:

```
https://<you>.github.io/portion-tracker/#/settings?targets=goal:maintain,kcal:3200,protein:210,carbs:410,fat:80,fibre:35
```

Keys: `goal` (`lose` | `maintain` | `gain`), `kcal` or `kj`, `protein`, `carbs`, `fat`, `fibre`. Any key you leave out stays blank.

## Recipe ideas

**Foods → Ideas** is a growing catalogue of high-protein, high-fibre recipes from `public/data/ideas.json`. A scheduled task adds two each morning; the rules it follows are in [docs/recipe-ideas.md](docs/recipe-ideas.md). Nutrition per serving is calculated from the AFCD foods each ingredient points to, never typed in. **Save to my recipes** copies an idea into your own Recipes so you can log it by serving (or weigh the cooked batch for grams).

## Back up your data (do this before changing phones)

Data is stored **only on this device, in this browser**. A Home Screen app on iPhone has storage that is separate from Safari tabs.
Safari may also clear website data that hasn't been used for a long time.

1. Go to **Settings → Download full backup (JSON)**. Save the file to iCloud Drive or Files.
2. On the new device or browser, open the app and go to **Settings → Restore from backup…**.
   - The file is validated completely before anything is changed. You'll see how many records are new, changed or the same.
   - **Merge** upserts records by ID, so restoring the same backup twice never creates duplicates.
   - **Replace** clears the device first.
3. **Export diary (CSV)** gives a spreadsheet-friendly diary: one row per entry, with kcal, kJ, macros and day status.

## Design decisions

### Entries are snapshots

Each diary entry stores:
- a frozen copy of the food data it was calculated from (name, brand, preparation, basis, nutrients, serving and density)
- the amount and unit
- the calculated nutrients

Editing a food, correcting a label, editing a recipe or refreshing an online product never changes past entries. When an entry's source has changed since it was logged, the entry editor shows **Update this entry to current data**.

### Saved meal vs recipe

- A **saved meal** is a list of separate foods. Logging it creates one entry per item, and each amount can be changed on its own. Example: chicken, rice and yoghurt.
- A **recipe** sums its weighed ingredients. Once you give the cooked batch weight, it is treated as "per 100 g of finished dish", and a 300 g portion gets 300/1200 of the batch. With servings it can also be logged per serving. Example: a curry.

### Units and conversions

Every food states its basis: per 100 g, per 100 mL, or per serving.
- Grams and millilitres are only converted when the food has a known density, from the AFCD specific gravity or entered from a label.
- Otherwise a per-100 mL food can only be logged in mL or in servings that are defined in mL.
- Energy is stored in kcal and shown in kcal or kJ, using 1 kcal = 4.184 kJ. The original label values (kJ or kcal, and their basis) are kept on the food.

### Unknown is not zero

Missing nutrients stay missing; they are never stored as 0. Totals report how many entries lack a value, for example "112 g protein logged · 1 entry missing protein". Recipes leave a nutrient unknown if any ingredient lacks it.

### Day completeness

Days are *unlogged*, *partial* (has entries) or *complete* (you marked it). Intake averages use complete days only, so unlogged days add no zeros.
Protein averages and target hit rates also leave out complete days that contain an entry with unknown protein.

### Trend

The weight trend is a simple trailing 7-calendar-day mean of daily weigh-ins, and needs at least 3 weigh-ins in the window. It is **not** an energy-expenditure model or a coaching algorithm. You review it and change targets yourself, from a date you choose.

No body weight, calorie target or protein target is built in.

## Data sources and licences

| Source | Used for | Licence |
|---|---|---|
| [Australian Food Composition Database – Release 3](https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd), © Food Standards Australia New Zealand | Generic foods (1,588 per 100 g profiles + 213 per 100 mL liquid profiles), densities from specific gravity | [CC BY 4.0](https://www.foodstandards.gov.au/legal-policies/copyright) |
| [Open Food Facts](https://world.openfoodfacts.org) | Barcode lookup and branded-product search (on demand, not bundled) | Database: ODbL; contents: Database Contents Licence |

Only the barcode or the search text is sent to Open Food Facts. Nothing else leaves the device.
Branding, the icon and the code are original. Portion isn't affiliated with FSANZ, Open Food Facts or any other tracker.

### Re-importing the AFCD

`public/data/afcd.json` is generated from the official spreadsheets:

```bash
# 1. Download from https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/data-files
#    "AFCD Release 3 - Nutrient profiles.xlsx" and "AFCD Release 3 - Food Details.xlsx"
pip install openpyxl
python3 scripts/import_afcd.py "AFCD Release 3 - Nutrient profiles.xlsx" "AFCD Release 3 - Food Details.xlsx"
```

The importer:
- reads the *per 100 g* sheet and the *per 100 mL* liquids sheet
- maps columns by header name, so a renamed column is reported rather than silently misread
- uses "Energy with dietary fibre, equated (kJ)" for energy
- takes density from "Specific Gravity"
- keeps blank cells as unknown

The app bundles the JSON; no sample or invented food data is shipped.

## Project layout

```
src/lib/      domain logic (no UI): portion maths, diary ops, recipes, search, OFF/AFCD mapping, progress, backup
src/ui/       React screens and sheets (Today, Foods, Progress, Settings, log/scan/quick-add, editors)
src/test/     vitest suite, run against an in-memory IndexedDB
src/sw-template.js   service worker template (precache list injected at build)
scripts/import_afcd.py   AFCD spreadsheet → public/data/afcd.json
```

Apple Shortcuts integration is out of scope for this release.

## Photo logging (Claude vision)

Tap **Photo** on Today, in search, or after a barcode miss. There are two modes:

- **Meal photo.** Take a photo of your plate (it opens the iPhone's rear camera) or choose one from your library. You can add a hint such as "cooked in 1 tbsp oil".
  - Claude lists each food it can see with an estimated weight in grams and a confidence level.
  - The app matches each food to your saved foods first, then to the AFCD. If nothing matches, the food is kept as an **AI estimate** using Claude's typical per-100 g values, and anything it couldn't estimate stays unknown.
  - You review the list before anything is logged: tick items in or out, change grams, swap the matched food, and choose the meal. Each food then becomes a normal diary entry.
- **Nutrition label.** Photograph the nutrition information panel.
  - Claude copies the printed values exactly: the per 100 g, per 100 mL or per serving column, kJ or kcal, the serving size, and any barcode number it can see.
  - The values open in the label form for you to check before saving.
  - After a barcode miss, the scanned barcode is attached to the new food, so the next scan finds it, even offline.

How it works:
- The app calls the Claude API (`claude-opus-5-5`, structured JSON output) directly from the browser with **your own Anthropic API key**.
- The key is stored only in this browser (**Settings → Photo recognition**) and is never included in backups. Create a key at console.anthropic.com; usage is billed to your Anthropic account.
- Photos are downscaled to at most 1568 px on the long edge, as JPEG, and sent only when you take or choose one. Nothing else from your diary is sent.
- Photo recognition needs a connection. Offline, the app says so and keeps the photo so you can retry.
- Portion weights from photos are estimates. Weigh food when it matters.
