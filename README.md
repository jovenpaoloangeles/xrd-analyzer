# XRD Analyzer

Powder X-ray diffraction analysis in the browser: peak fitting, phase identification, size–strain analysis and Rietveld refinement. Files are processed on your own computer and never uploaded.

**Open it: <https://jovenpaoloangeles.github.io/xrd-analyzer/>**

## What it does

| | |
|---|---|
| **Files** | `.xy` `.xye` `.csv` `.txt` `.dat`, PANalytical `.xrdml`, Rigaku `.ras`, Bruker `.raw` (v1–3) and `.brml`, structures as `.cif` |
| **Background** | SNIP, rolling ball, sliding minimum, spline, polynomial with peak rejection |
| **Peaks** | Noise-based detection; pseudo-Voigt fits with Kα₂, overlap handling and standard errors |
| **Phases** | CIF overlays with hkl labels, a ranked search of 53 common phases, measured references, lattice refinement |
| **Size and strain** | Scherrer, Williamson–Hall, instrument calibration from a standard, crystallinity estimate |
| **Refinement** | Multi-phase Rietveld: weight fractions, cells, peak shape, displacement, texture |
| **Output** | HTML report with every setting, CSV tables, SVG and PNG charts, project files |

## Limits

- The refinement does not change atom positions or occupancies, and assumes Bragg–Brentano geometry without a monochromator. It does not model absorption or microabsorption.
- Crystallite sizes depend on the instrument width. Calibrate with a standard such as LaB₆ before quoting them.
- The built-in phase list is small. A good score is a hint, not an identification.
- `.xrdml`, `.ras`, `.raw` and `.brml` reading follows the published layouts and is tested on constructed files, not on a wide range of instrument exports.
- Check results meant for publication in an established program such as GSAS-II, FullProf or TOPAS.

## How it is checked

`npm test` compares results with values known independently: structure factors from [gemmi](https://gemmi.readthedocs.io), a measured gold pattern with a published cell ([RRUFF R070279](https://rruff.info/R070279)), and synthetic patterns with known peak widths, mixtures and texture.

## Development

Needs Node 22.

```bash
npm ci
npm run dev        # start locally
npm test           # unit and interface tests
npm run lint
npm run build      # type-check and build into dist/
```

- `src/core/` – the science, without any interface code
- `src/app/` – project state, background worker, export
- `src/components/` – the interface
- `scripts/generate_crystal_data.py` – regenerates the space-group and scattering tables

Pushing to `main` runs the checks and, if they pass, deploys to GitHub Pages.
