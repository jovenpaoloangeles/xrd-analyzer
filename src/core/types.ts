export interface Radiation {
  name: string;
  /** Kα1 (or the only) wavelength in Å. */
  ka1: number;
  /** Kα2 wavelength in Å; omitted for monochromatic radiation. */
  ka2?: number;
  /** Kα2 / Kα1 intensity ratio. */
  ratio?: number;
  /** Element whose anomalous dispersion table applies. */
  anode?: string;
}

/** A measured pattern as read from a file. Never modified by processing. */
export interface Pattern {
  name: string;
  x: number[];
  y: number[];
  radiation?: Radiation;
  notes?: string[];
}

export type Role = 'sample' | 'reference';

export interface Dataset extends Pattern {
  id: string;
  role: Role;
  color: string;
  visible: boolean;
  radiation: Radiation;
  /** Subtracted from every measured 2θ value, in degrees. */
  shift: number;
  /** Positions (2θ) of detected peaks the user has excluded. */
  excluded: number[];
}

export type BackgroundMethod = 'snip' | 'rolling' | 'sliding' | 'spline' | 'polynomial';

export interface Params {
  range: { min: number | null; max: number | null };
  smoothing: { enabled: boolean; window: number; order: number };
  background: { enabled: boolean; method: BackgroundMethod; width: number; order: number };
  peaks: {
    /** Minimum prominence in units of the local noise. */
    snr: number;
    /** Minimum height in percent of the strongest point. */
    minHeight: number;
    /** Minimum separation in degrees. */
    minDistance: number;
    stripKa2: boolean;
  };
  size: {
    shapeFactor: number;
    /** Constant instrumental FWHM in degrees; used when caglioti is null. */
    instrumentFwhm: number;
    caglioti: { u: number; v: number; w: number } | null;
    correction: 'gaussian' | 'lorentzian' | 'mixed';
  };
  display: {
    axis: '2theta' | 'd' | 'q';
    scale: 'linear' | 'sqrt' | 'log';
    normalize: 'none' | 'max' | 'area';
    mode: 'overlay' | 'waterfall';
    /** Waterfall step in percent of the tallest pattern. */
    offset: number;
    showBackground: boolean;
    showFit: boolean;
    showPeaks: boolean;
    showHkl: boolean;
  };
}

export interface Peak {
  angle: number;
  angleError?: number;
  /** Fitted Kα1 height above background. */
  height: number;
  heightError?: number;
  fwhm: number;
  fwhmError?: number;
  /** Pseudo-Voigt mixing: 0 = Gaussian, 1 = Lorentzian. */
  eta: number;
  area: number;
  areaError?: number;
  d: number;
  /** Relative height, strongest = 100. */
  relative: number;
  /** Fit quality of the region holding this peak; undefined when no fit was possible. */
  r2?: number;
  /** false: width estimated from the half-maximum, not from a fit. */
  fitted: boolean;
  /** Scherrer size in nm; undefined when the peak is not broader than the instrument. */
  size?: number;
  sizeError?: number;
}

export interface WilliamsonHall {
  size: number | null;
  sizeError: number | null;
  /** Microstrain, dimensionless. */
  strain: number;
  strainError: number;
  r2: number;
  points: { x: number; y: number; angle: number }[];
  slope: number;
  intercept: number;
}

export interface Analysis {
  x: number[];
  raw: number[];
  smoothed: number[];
  background: number[];
  net: number[];
  peaks: Peak[];
  /** Sum of fitted peaks, NaN outside fitted regions. */
  fit: number[];
  crystallinity: number | null;
}

export interface AtomSite {
  label: string;
  symbol: string;
  x: number;
  y: number;
  z: number;
  occupancy: number;
  /** Isotropic displacement parameter in Å². */
  b?: number;
}

export interface Cell {
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
}

export interface Structure {
  name: string;
  formula?: string;
  cell: Cell;
  spaceGroup: string;
  number: number;
  /** Every symmetry operation, as x,y,z triplets. */
  ops: string[];
  atoms: AtomSite[];
  warnings: string[];
}

export interface Phase {
  id: string;
  structure: Structure;
  color: string;
  visible: boolean;
}

export interface Reflection {
  h: number;
  k: number;
  l: number;
  d: number;
  angle: number;
  multiplicity: number;
  f2: number;
  /** Relative intensity, strongest = 100. */
  relative: number;
}
