"""Regenerate src/core/data/{spacegroups,elements}.json from gemmi.

    pip install gemmi && python scripts/generate_crystal_data.py

- spacegroups.json: every tabulated setting as [number, extended H-M symbol, generators]
- elements.json: symbol -> { w: atomic weight, f: Cromer-Mann a1..a4 b1..b4 c (IT92),
  d: { anode: [f', f''] } at the K-alpha1 wavelength }
"""
import json
from pathlib import Path
import gemmi

OUT = Path(__file__).resolve().parent.parent / "src/core/data"
ANODES = {"Cu": 1.540593, "Co": 1.788996, "Cr": 2.289726, "Fe": 1.936041, "Mo": 0.709317, "Ag": 0.559421}
HC = 12398.4198


def key(op):
    return op.wrap().triplet().replace(" ", "")


def close(gens):
    seen = {"x,y,z": gemmi.Op("x,y,z")}
    todo = list(seen.values())
    while todo:
        a = todo.pop()
        for g in gens:
            b = (g * a).wrap()
            if key(b) not in seen:
                seen[key(b)] = b
                todo.append(b)
    return seen


def generators(sg):
    ops = [o.wrap() for o in sg.operations()]
    gens, have = [], {"x,y,z"}
    # High-order operations first keeps the list short.
    while len(have) < len(ops):
        best = max((o for o in ops if key(o) not in have), key=lambda o: len(close(gens + [o])))
        gens.append(best)
        have = set(close(gens))
    assert have == {key(o) for o in ops}, sg.xhm()
    return [key(g) for g in gens]


groups = [[s.number, s.xhm(), ";".join(generators(s))] for s in gemmi.spacegroup_table()]
elements = {}
for z in range(1, 99):
    e = gemmi.Element(z)
    if e.it92 is None:
        continue
    disp = {}
    for name, lam in ANODES.items():
        fp, fpp = gemmi.cromer_liberman(z=z, energy=HC / lam * 1.0) if z > 2 else (0.0, 0.0)
        disp[name] = [round(fp, 3), round(fpp, 3)]
    elements[e.name] = {"w": round(e.weight, 4), "f": [round(c, 5) for c in e.it92.get_coefs()], "d": disp}

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "spacegroups.json").write_text(json.dumps(groups, separators=(",", ":")))
(OUT / "elements.json").write_text(json.dumps(elements, separators=(",", ":")))
print(len(groups), "settings,", len(elements), "elements")
