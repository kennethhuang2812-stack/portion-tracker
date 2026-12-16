#!/usr/bin/env python3
"""Search the bundled AFCD data for ingredient ids (used when adding recipe ideas).

Usage: python3 scripts/find_afcd.py "chicken breast" "rolled oats" ...
Prints id, basis, protein/fibre/kJ per 100 g (or 100 mL) for the best name matches.
"""
import json, sys, pathlib
doc = json.loads((pathlib.Path(__file__).resolve().parent.parent / 'public/data/afcd.json').read_text())
for q in sys.argv[1:]:
    words = q.lower().split()
    hits = [f for f in doc['foods'] if all(w in f['name'].lower() for w in words)]
    hits.sort(key=lambda f: len(f['name']))
    print(f'## {q} ({len(hits)} matches)')
    for f in hits[:12]:
        n = f['n']
        print(f"  {f['id']:<12} {f['per']:<6} P {n.get('protein','?')}  Fib {n.get('fibre','?')}  kJ {n.get('kj','?')}  | {f['name']}")
