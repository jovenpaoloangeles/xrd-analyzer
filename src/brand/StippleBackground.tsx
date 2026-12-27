import { useEffect, useRef } from 'react';
import { terrainDots } from './terrain';

const FRAME_MS = 33;
// Drift stops this long after the last cursor movement: no battery use at rest,
// and nothing keeps moving behind the text for more than 5 seconds (WCAG 2.2.2).
const REST_MS = 4000;

/** Decorative dotted hills behind the page. A still picture under reduced motion. */
export function StippleBackground({ theme }: { theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pointer = { x: 0, y: 0, strength: 0, glow: 0 };
    let target = { x: 0, y: 0, on: false, glow: 0 };
    let raf = 0;
    let last = 0;
    let time = 0;
    let restAt = performance.now() + REST_MS;

    const draw = () => {
      const { innerWidth: w, innerHeight: h } = window;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = getComputedStyle(canvas).color;
      for (const d of terrainDots(w, h, time, pointer)) {
        ctx.globalAlpha = d.alpha;
        ctx.fillRect(d.x, d.y, d.size, d.size);
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (now - last >= FRAME_MS) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        // Slow to a stop over the last second instead of freezing.
        time += still ? 0 : dt * Math.min(1, Math.max(0, (restAt - now) / 1000));
        pointer.x += (target.x - pointer.x) * 0.25;
        pointer.y += (target.y - pointer.y) * 0.25;
        pointer.strength += ((target.on && now < restAt ? 1 : 0) - pointer.strength) * 0.12;
        pointer.glow += (target.glow - pointer.glow) * 0.25;
        draw();
      }
      if (!still && (now < restAt || pointer.strength > 0.01)) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      raf ||= requestAnimationFrame(frame);
    };
    const onMove = (e: PointerEvent) => {
      // The hills rest while someone works in a card, so that they never slow down a fit.
      if (still || (e.target as Element).closest('.glass')) return;
      if (!target.on || pointer.strength < 0.02) Object.assign(pointer, { x: e.clientX, y: e.clientY });
      target = { x: e.clientX, y: e.clientY, on: true, glow: 1 };
      restAt = performance.now() + REST_MS;
      wake();
    };
    const onLeave = () => {
      target.on = false;
      wake();
    };

    wake();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', wake);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', wake);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [theme]);

  return <canvas ref={ref} aria-hidden="true" className="stipple" />;
}
