import type { ReactNode } from 'react';

const Item = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t pt-5">
    <h3 className="text-lg">{title}</h3>
    <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
  </section>
);

export const GuideTab = () => (
  <div className="max-w-3xl space-y-6">
    <h2 className="text-3xl">From a raw scan to phases, sizes and weight fractions.</h2>
    <Item title="1. Open a pattern">
      <p>Open one or more files, or drop them on the Patterns box. Two-column text (.xy, .csv, .txt, .dat), PANalytical .xrdml, Rigaku .ras, Bruker .raw (versions 1 to 3) and .brml are read. Everything runs in your browser; no file is uploaded.</p>
      <p>Check the radiation of the selected pattern. It is read from the file when possible and otherwise assumed to be Cu Kα.</p>
    </Item>
    <Item title="2. Set the background">
      <p>Tick “Background” above the chart to see the curve under your data. If it climbs into the peaks, increase the width. SNIP suits most patterns; a polynomial works well when the background is smooth and simple.</p>
    </Item>
    <Item title="3. Check the peaks">
      <p>Peaks must rise above the local noise by the chosen factor. Each is fitted with a pseudo-Voigt function, overlapping ones together, and with its Kα2 partner included. Untick peaks from the holder, from Kβ or from a known impurity.</p>
    </Item>
    <Item title="4. Identify phases">
      <p>The score combines how many expected lines are present, how close they are, how well intensities agree and how much of your pattern is explained. It is a ranking aid, not a probability. Confirm with chemistry, and add your own CIF files for anything beyond the built-in list.</p>
    </Item>
    <Item title="5. Size and strain">
      <p>Sizes use D = Kλ / (β cos θ) after removing the instrument’s width. Without a calibration they rest on an assumed instrument width, so treat them as approximate, above all beyond about 50 nm. Measure a standard such as LaB₆ and use “Calibrate from this pattern” for real values. The size is that of coherently scattering domains, which can be smaller than the particles seen in a microscope.</p>
    </Item>
    <Item title="6. Refine">
      <p>The Rietveld refinement fits scale, background, unit cells, peak widths, sample displacement and, if chosen, texture and an overall displacement parameter. Atom positions and occupancies stay as given. It assumes Bragg–Brentano geometry without a monochromator, and spherical, random grains with no microabsorption.</p>
      <p>For publication, check the result in an established program such as GSAS-II, FullProf or TOPAS.</p>
    </Item>
    <Item title="Crystallinity">
      <p>This is the share of peak area in everything above a baseline drawn under the background curve. Broad humps held by the background count as amorphous. It depends on the background width and is best used to compare samples measured and processed the same way.</p>
    </Item>
    <Item title="Saving your work">
      <p>Your last session is kept in this browser and offered when you return. Use Export to save a project file you can move or share, a report that lists every setting, CSV tables, or the chart as SVG or PNG. Ctrl+Z (⌘Z) undoes any change.</p>
    </Item>
    <Item title="Contact">
      <p>
        <a className="text-foreground underline underline-offset-4" href="https://github.com/jovenpaoloangeles/xrd-analyzer/">Source code and issues on GitHub</a>
        {' · '}
        <a className="text-foreground underline underline-offset-4" href="mailto:jovenpaoloangeles@gmail.com">jovenpaoloangeles@gmail.com</a>
      </p>
      <p>Scattering factors, dispersion corrections and space-group tables were generated with gemmi.</p>
    </Item>
  </div>
);
