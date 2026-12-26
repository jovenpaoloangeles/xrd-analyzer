import { useEffect, useRef, useState } from 'react';

export type Figure = { data: Record<string, unknown>[]; layout: Record<string, unknown> };

const load = () => import('plotly.js-basic-dist-min').then((m) => m.default);

export function Plot({ figure, className, label }: { figure: Figure; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let live = true;
    load()
      .then((P) => (live && ref.current ? P.react(ref.current, figure.data, figure.layout, { displaylogo: false, responsive: false, displayModeBar: window.matchMedia('(hover: none)').matches ? false : 'hover', modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toImage'] }) : undefined))
      .then(() => live && setState('ready'), () => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [figure]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (el.classList.contains('js-plotly-plot') && el.offsetParent) load().then((P) => el.isConnected && P.Plots.resize(el));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      load().then((P) => P.purge(el), () => undefined);
    };
  }, []);
  return (
    <div className={`relative ${className ?? ''}`} role="figure" aria-label={label}>
      <div ref={ref} className="h-full w-full" />
      {state !== 'ready' && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
          {state === 'loading' ? 'Loading chart…' : 'The chart could not be loaded. Reload the page to try again.'}
        </div>
      )}
    </div>
  );
}

/** Render a figure to a data URL at publication size. */
export async function figureImage(figure: Figure, format: 'svg' | 'png', width = 1000, height = 600): Promise<string> {
  const P = await load();
  return P.toImage(figure, { format, width, height, scale: format === 'png' ? 3 : 1 });
}
