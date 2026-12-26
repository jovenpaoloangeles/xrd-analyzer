const LN2 = Math.LN2;

/** Pseudo-Voigt with unit height. */
export const pseudoVoigt = (dx: number, fwhm: number, eta: number) => {
  const u = (dx / fwhm) ** 2;
  return eta / (1 + 4 * u) + (1 - eta) * Math.exp(-4 * LN2 * u);
};

/** Area of a unit-height pseudo-Voigt with unit FWHM. */
export const pseudoVoigtArea = (eta: number) => (eta * Math.PI) / 2 + ((1 - eta) * Math.sqrt(Math.PI / LN2)) / 2;

/** Thompson–Cox–Hastings: combine Gaussian and Lorentzian widths into one pseudo-Voigt. */
export function combineWidths(gauss: number, lorentz: number) {
  const g = Math.max(gauss, 1e-6);
  const l = Math.max(lorentz, 0);
  const fwhm = (g ** 5 + 2.69269 * g ** 4 * l + 2.42843 * g ** 3 * l ** 2 + 4.47163 * g ** 2 * l ** 3 + 0.07842 * g * l ** 4 + l ** 5) ** 0.2;
  const q = l / fwhm;
  return { fwhm, eta: Math.min(1, Math.max(0, 1.36603 * q - 0.47719 * q * q + 0.11116 * q ** 3)) };
}
