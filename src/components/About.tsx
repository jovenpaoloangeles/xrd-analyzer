import React from 'react';
import { Card } from './ui/card';

const STEPS = [
  ['Open your data', 'Choose or drop a CSV, TXT or DAT file with the angle (2θ) first and the intensity second. You can also paste the numbers.'],
  ['Read the plot', 'Drag to zoom, and point at the line to read its values. The buttons in the corner of the chart pan, zoom and save a PNG.'],
  ['Clean it', 'Smooth the pattern or subtract its background under Processing.'],
  ['Find the peaks', 'Peaks are marked on the plot and listed below it. Set a minimum height, distance or prominence to leave out the small ones.'],
  ['Compare it', 'Open a reference pattern to see which peaks match. Waterfall mode moves the patterns apart.'],
  ['Refine a structure', 'Open a CIF file under Rietveld refinement to compare your pattern with a calculated one.'],
  ['Save your results', 'Export the plotted data as CSV, or the peak list as text or JSON.'],
] as const;

const About: React.FC = () => (
  <Card className="p-6 md:p-8">
    <h2 className="font-display text-3xl font-medium tracking-tight">How to use it</h2>
    <ol className="mt-6 grid max-w-3xl gap-6">
      {STEPS.map(([title, text]) => (
        <li key={title}>
          <h3 className="font-medium">{title}</h3>
          <p className="mt-1 leading-relaxed text-muted-foreground">{text}</p>
        </li>
      ))}
    </ol>
    <div className="mt-10 border-t pt-6">
      <h2 className="font-display text-2xl font-medium tracking-tight">How it calculates</h2>
      <div className="mt-4 grid max-w-3xl gap-4 leading-relaxed text-muted-foreground">
        <p><b className="font-medium text-foreground">Peaks</b> must stand six times above the noise. All of them are fitted together with pseudo-Voigt shapes over a smooth background, always on the data as measured, because smoothing widens peaks.</p>
        <p><b className="font-medium text-foreground">Crystallite size</b> follows Scherrer, D = 0.9 λ ÷ (β cos θ), after taking off the width of your instrument, which you set under Instrument. The default of 0.1° is only a guess. The method works up to about 100 nm. Strain also widens peaks, and is counted as small size here.</p>
        <p><b className="font-medium text-foreground">Rietveld refinement</b> fits one phase: its cell, scale, zero shift, peak width and shape, overall vibration, and background. Atom positions stay as in the CIF file, which should list its symmetry operations. It does not correct for preferred orientation or absorption, or refine several phases. For published work, use a full package such as GSAS-II or FullProf.</p>
        <p>Scattering factors are from Waasmaier and Kirfel, <i>Acta Crystallographica</i> A51, 416 (1995). Line positions and intensities were checked against pymatgen.</p>
      </div>
    </div>
    <div className="mt-10 border-t pt-6">
      <h2 className="label">Questions and bugs</h2>
      <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <a className="underline underline-offset-4" href="https://github.com/jovenpaoloangeles/xrd-analyzer/" target="_blank" rel="noopener noreferrer">Code on GitHub</a>
        <a className="underline underline-offset-4" href="mailto:jovenpaoloangeles@gmail.com">jovenpaoloangeles@gmail.com</a>
      </p>
    </div>
  </Card>
);

export default About;
