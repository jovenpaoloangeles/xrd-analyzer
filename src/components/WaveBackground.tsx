import { useEffect, useRef } from 'react';

/** Still version of the portfolio's dotted landscape. Drawn once per size and theme, so it costs nothing while working. */
export function WaveBackground({ dark }: { dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      const c = canvas.getContext('2d');
      if (!c) return;
      c.scale(ratio, ratio);
      c.fillStyle = dark ? '#ffffff' : '#1f1f1f';
      const rows = 46;
      for (let r = 0; r < rows; r++) {
        const depth = r / rows;
        const base = h * (0.25 + 0.85 * depth);
        c.globalAlpha = (dark ? 0.16 : 0.3) * (0.35 + 0.65 * depth);
        for (let x = 0; x < w; x += 6) {
          const u = x / 300;
          const lift =
            70 * Math.sin(u * 1.1 + r * 0.09) + 45 * Math.sin(u * 2.3 - r * 0.13 + 1.7) + 60 * Math.max(0, Math.sin(u * 0.7 + 2.2 + r * 0.05)) ** 3;
          // Small fixed scatter so rows do not read as lines.
          const j = Math.sin(x * 12.9898 + r * 78.233) * 43758.5453;
          c.fillRect(x + (j - Math.floor(j)) * 4, base - lift * (0.5 + depth), 1, 1);
        }
      }
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [dark]);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 -z-10 h-full w-full" />;
}
