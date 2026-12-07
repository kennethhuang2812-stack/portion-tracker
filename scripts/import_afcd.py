#!/usr/bin/env python3
"""Convert the Australian Food Composition Database (AFCD) Release 3 spreadsheets
into the compact JSON the app bundles at public/data/afcd.json.

Source: Food Standards Australia New Zealand (FSANZ), AFCD Release 3
  https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/data-files
Licence: CC BY 4.0 (Australia) per https://www.foodstandards.gov.au/legal-policies/copyright
Attribution: (c) Food Standards Australia New Zealand

Usage:
  pip install openpyxl
  python3 scripts/import_afcd.py "AFCD Release 3 - Nutrient profiles.xlsx" "AFCD Release 3 - Food Details.xlsx"

Writes public/data/afcd.json. Nothing in this script contacts the network.
"""
import json
import os
import re
import sys

import openpyxl

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "afcd.json")

# app nutrient key -> AFCD column header (normalised: lower case, single spaces)
COLUMNS = {
    "kj": "energy with dietary fibre, equated (kj)",
    "protein": "protein (g)",
    "fat": "fat, total (g)",
    "carbs": "available carbohydrate, with sugar alcohols (g)",
    "fibre": "total dietary fibre (g)",
    "sugars": "total sugars (g)",
    "satFat": "total saturated fatty acids, equated (g)",
    "sodium": "sodium (na) (mg)",
    "potassium": "potassium (k) (mg)",
    "calcium": "calcium (ca) (mg)",
    "iron": "iron (fe) (mg)",
    "magnesium": "magnesium (mg) (mg)",
    "zinc": "zinc (zn) (mg)",
    "vitC": "vitamin c (mg)",
    "b12": "cobalamin (b12) (ug)",
    "cholesterol": "cholesterol (mg)",
    "caffeine": "caffeine (mg)",
    "alcohol": "alcohol (g)",
}


def norm(h):
    return re.sub(r"\s+", " ", str(h or "")).strip().lower()


def find_header(ws):
    for i, row in enumerate(ws.iter_rows(min_row=1, max_row=10, values_only=True), start=1):
        if row and norm(row[0]) == "public food key":
            return i, [norm(c) for c in row]
    raise SystemExit(f"Header row not found in sheet {ws.title}")


def read_sheet(ws):
    hrow, headers = find_header(ws)
    idx = {k: headers.index(v) for k, v in COLUMNS.items() if v in headers}
    missing = [k for k in COLUMNS if k not in idx]
    if missing:
        print(f"[{ws.title}] columns not found (left unknown): {missing}", file=sys.stderr)
    name_i = headers.index("food name")
    out = {}
    for row in ws.iter_rows(min_row=hrow + 1, values_only=True):
        key = row[0]
        if not key:
            continue
        n = {}
        for k, i in idx.items():
            v = row[i]
            if isinstance(v, (int, float)):
                n[k] = round(float(v), 3)
        out[str(key)] = {"name": str(row[name_i]).strip(), "n": n}
    return out


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
    solids = None
    liquids = {}
    for ws in wb.worksheets:
        t = ws.title.lower()
        if "per 100 g" in t:
            solids = read_sheet(ws)
        elif "per 100 ml" in t:
            liquids = read_sheet(ws)
    if solids is None:
        raise SystemExit("Could not find the 'per 100 g' sheet")

    gravity = {}
    if len(sys.argv) > 2:
        wb2 = openpyxl.load_workbook(sys.argv[2], read_only=True, data_only=True)
        for ws in wb2.worksheets:
            try:
                hrow, headers = find_header(ws)
            except SystemExit:
                continue
            if "specific gravity" not in headers:
                continue
            gi = headers.index("specific gravity")
            for row in ws.iter_rows(min_row=hrow + 1, values_only=True):
                if row[0] and isinstance(row[gi], (int, float)) and row[gi] > 0:
                    gravity[str(row[0])] = round(float(row[gi]), 4)

    foods = []
    for key, f in solids.items():
        item = {"id": key, "name": f["name"], "per": "g100", "n": f["n"]}
        if key in gravity:
            item["density"] = gravity[key]
        foods.append(item)
    # Liquids also have an explicit per-100 mL profile: keep it as its own record
    for key, f in liquids.items():
        item = {"id": key + "-ml", "name": f["name"], "per": "mL100", "n": f["n"]}
        if key in gravity:
            item["density"] = gravity[key]
        foods.append(item)

    doc = {
        "source": "Australian Food Composition Database - Release 3",
        "publisher": "Food Standards Australia New Zealand",
        "licence": "CC BY 4.0",
        "attribution": "(c) Food Standards Australia New Zealand",
        "url": "https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd",
        "energyNote": "Energy with dietary fibre, equated (kJ)",
        "foods": foods,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, separators=(",", ":"), ensure_ascii=False)
    print(f"Wrote {len(foods)} foods ({len(liquids)} per-100 mL) to {os.path.normpath(OUT)}")


if __name__ == "__main__":
    main()
