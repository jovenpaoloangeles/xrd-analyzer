import type { Theme } from './brand/useTheme';

/** The first pattern is black (white in dark mode) and the second gold, as on the portfolio. */
const LIGHT = ['#1f1f1f', '#b8862b', '#257de0', '#00b894', '#ee7fac', '#008a17', '#6a4ce2'];
const DARK = ['#fafafa', '#d4a445', '#338ced', '#00a888', '#e24d8b', '#0aac23', '#9887ef'];

/** A pattern keeps its place in the list, so its color can follow light and dark mode. */
export const colorName = (index: number) => `pattern-${index % LIGHT.length}`;

export function resolveColor(name: string, theme: Theme): string {
  return (theme === 'dark' ? DARK : LIGHT)[Number(name.split('-')[1])] ?? name;
}

export const CHART: Record<Theme, { surface: string; ink: string; muted: string; grid: string; match: string }> = {
  light: { surface: '#ffffff', ink: '#1f1f1f', muted: '#616161', grid: '#ebebeb', match: '#ec4647' },
  dark: { surface: '#292929', ink: '#fafafa', muted: '#b0b0b0', grid: '#3b3b3b', match: '#eb6263' },
};
