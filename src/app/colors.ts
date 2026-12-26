import type { Dataset, Phase } from '../core/types';

/** Fixed order; checked for colour-vision deficiency in light and dark. */
const SLOTS: [string, string][] = [
  ['#257de0', '#338ced'], ['#f47230', '#e76624'], ['#00b894', '#00a888'], ['#f2a600', '#d28e05'],
  ['#ee7fac', '#e24d8b'], ['#008a17', '#0aac23'], ['#6a4ce2', '#9887ef'], ['#ec4647', '#eb6263'],
];

/** Stored colours are a slot number ("0"–"7"), "grey" once the slots run out, or a hex value the user picked. */
export const resolveColor = (color: string, dark: boolean) =>
  /^#[0-9a-f]{6}$/i.test(color) ? color : SLOTS[Number(color)]?.[dark ? 1 : 0] ?? (dark ? '#9c9c9c' : '#666666');

export const nextColor = (used: (Dataset | Phase)[]) => {
  const taken = new Set(used.map((u) => u.color));
  const free = SLOTS.findIndex((_, i) => !taken.has(String(i)));
  return free < 0 ? 'grey' : String(free);
};
