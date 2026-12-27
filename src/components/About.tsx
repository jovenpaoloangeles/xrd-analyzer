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
      <h2 className="label">Questions and bugs</h2>
      <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <a className="underline underline-offset-4" href="https://github.com/jovenpaoloangeles/xrd-analyzer/" target="_blank" rel="noopener noreferrer">Code on GitHub</a>
        <a className="underline underline-offset-4" href="mailto:jovenpaoloangeles@gmail.com">jovenpaoloangeles@gmail.com</a>
      </p>
    </div>
  </Card>
);

export default About;
