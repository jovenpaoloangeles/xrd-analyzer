import type { RefinementResult } from './utils/rietveld';

export interface XRDData {
  angle: number;
  intensity: number;
}

export interface ProcessedData extends XRDData {
  backgroundSubtracted?: number;
  smoothed?: number;
}

export interface Peak {
  angle: number;
  intensity: number;
  /** One standard error of the angle, from the fit. */
  angleError?: number;
  /** FWHM in degrees. Missing when the peak could not be fitted. */
  width?: number;
  widthError?: number;
  area?: number;
  /** nm. Missing when the peak is no wider than the instrument makes it. */
  crystalliteSize?: number;
  fit?: {
    type: 'gaussian' | 'lorentzian' | 'pseudoVoigt';
    params: {
      amplitude: number;
      center: number;
      width: number;
      mixing?: number; // for pseudo-voigt
    };
  };
}

export interface AtomSite {
  label: string;
  symbol: string;
  x: number;
  y: number;
  z: number;
  occupancy: number;
  B_iso?: number;
}

export interface CrystalStructure {
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
  spaceGroup?: string;
  /** Symmetry operations such as "-x,y+1/2,z", when the file lists them. */
  symmetry?: string[];
  atoms: AtomSite[];
}

export interface DataSet {
  id: string;
  name: string;
  type: 'sample' | 'reference';
  color: string;
  data: ProcessedData[];
  peaks: Peak[];
  visible: boolean;
}

export interface ProcessingParams {
  smoothing: {
    enabled: boolean;
    windowSize: number;
    polynomialOrder: number;
  };
  background: {
    enabled: boolean;
    method: string;
    windowSize: number;
    iterations: number;
  };
  peaks: {
    minHeight: number;
    minDistance: number;
    minProminence: number;
    instrumentBroadening: number; // in degrees 2θ
    wavelength: number; // in Angstroms
    useMinHeight: boolean;
    useMinDistance: boolean;
    useMinProminence: boolean;
    /** The beam holds Kα2 as well as Kα1. */
    kAlpha2?: boolean;
  };
  comparison: {
    mode: 'overlay' | 'waterfall';
    offset: number;
  };
  rietveld: {
    enabled: boolean;
    cifContent?: string;
    result?: RefinementResult;
    /** The id of the pattern that was refined. */
    resultFor?: string;
    /** Why the last refinement or file did not work. */
    problem?: string;
    structure?: CrystalStructure;
  };
}