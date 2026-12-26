import type { Dispatch } from 'react';
import { Checkbox } from './ui/checkbox';
import { Empty, Notice, Stat } from './controls';
import { isExcluded } from '../core/analyze';
import { kBetaGhosts } from '../core/radiation';
import type { Analysis, Dataset } from '../core/types';
import { withError } from '../app/format';
import type { Action } from '../app/state';
import { cn } from '../lib/utils';

export function PeaksTab({ dataset: d, analysis: a, dispatch }: { dataset: Dataset; analysis: Analysis; dispatch: Dispatch<Action> }) {
  if (!a.peaks.length) return <Empty title="No peaks found">Lower the signal/noise or minimum height under Peak detection, or check that the background is not removing your peaks.</Empty>;
  const ghosts = kBetaGhosts(a.peaks, d.radiation);
  const strongest = a.peaks.reduce((m, p) => (p.height > m.height ? p : m));
  const estimated = a.peaks.filter((p) => !p.fitted).length;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        <Stat label="Peaks" value={a.peaks.length} note={d.excluded.length ? `${a.peaks.filter((p) => isExcluded(p, d.excluded)).length} excluded` : undefined} />
        <Stat label="Strongest" value={`${strongest.angle.toFixed(2)}°`} note={`d = ${strongest.d.toFixed(4)} Å`} />
        <Stat label="Its FWHM" value={`${strongest.fwhm.toFixed(3)}°`} />
        <Stat label="Crystallinity" value={a.crystallinity === null ? '–' : `≈ ${a.crystallinity.toFixed(0)}%`} note={a.crystallinity === null ? 'needs background' : 'estimate, see Guide'} />
      </div>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Use</th><th>2θ (°)</th><th>d (Å)</th><th>I (%)</th><th>Height</th><th>FWHM (°)</th><th>η</th><th>Area</th><th>Size (nm)</th><th>R²</th>
            </tr>
          </thead>
          <tbody>
            {a.peaks.map((p, i) => {
              const out = isExcluded(p, d.excluded);
              return (
                <tr key={i} className={cn(out && 'text-muted-foreground')}>
                  <td><Checkbox className="align-middle" aria-label={`Use the peak at ${p.angle.toFixed(2)}°`} checked={!out} onCheckedChange={() => dispatch({ type: 'togglePeak', id: d.id, angle: p.angle })} /></td>
                  <td>
                    {withError(p.angle, p.angleError)}
                    {ghosts.has(p.angle) && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs">Kβ?</span>}
                  </td>
                  <td>{p.d.toFixed(4)}</td>
                  <td>{p.relative.toFixed(1)}</td>
                  <td>{withError(p.height, p.heightError, 0)}</td>
                  <td>{withError(p.fwhm, p.fwhmError)}</td>
                  <td>{p.fitted ? p.eta.toFixed(2) : 'est.'}</td>
                  <td>{withError(p.area, p.areaError, 1)}</td>
                  <td>{withError(p.size, p.sizeError, 1)}</td>
                  <td>{p.r2?.toFixed(3) ?? '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {estimated > 0 && <Notice>{estimated} peak{estimated > 1 ? 's' : ''} marked “est.” could not be fitted, usually because too few points cover {estimated > 1 ? 'them' : 'it'}. The width is read off at half height instead.</Notice>}
      {ghosts.size > 0 && <Notice>“Kβ?” marks weak peaks where leftover Kβ radiation would repeat a strong one. Untick them before matching phases if your setup has no Kβ filter.</Notice>}
      <Notice>Digits in parentheses are the fit’s standard error in the last place. Sizes also depend on the instrument width set under Size & strain. Unticked peaks are left out of phase matching, lattice refinement and size–strain analysis.</Notice>
    </div>
  );
}
