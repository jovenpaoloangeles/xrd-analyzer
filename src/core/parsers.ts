import { strFromU8, unzipSync } from 'fflate';
import { radiationFor } from './radiation';
import type { Pattern } from './types';

export const ACCEPTED = ['.xy', '.xye', '.csv', '.txt', '.dat', '.asc', '.xrdml', '.ras', '.raw', '.brml', '.uxd', '.chi'];
const MAX_BYTES = 100 * 1024 * 1024;

/** Sort by angle, average repeated angles and reject data that cannot be a pattern. */
function finish(p: Pattern): Pattern {
  if (p.x.length < 5) throw new Error('Fewer than five data points were found.');
  const order = p.x.map((_, i) => i).sort((a, b) => p.x[a] - p.x[b]);
  const x: number[] = [];
  const y: number[] = [];
  const n: number[] = [];
  for (const i of order) {
    const k = x.length - 1;
    if (k >= 0 && Math.abs(p.x[i] - x[k]) < 1e-7) {
      y[k] += p.y[i];
      n[k]++;
    } else {
      x.push(p.x[i]);
      y.push(p.y[i]);
      n.push(1);
    }
  }
  if (x.length < 5) throw new Error('Fewer than five different angles were found.');
  if (x[0] < -20 || x[x.length - 1] > 180) throw new Error('The first column does not look like 2θ in degrees (it leaves the range up to 180).');
  return { ...p, x, y: y.map((v, i) => v / n[i]) };
}

/** Two or more columns of numbers: angle, intensity. Handles headers, comments and decimal commas. */
export function parseText(text: string, name: string): Pattern {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).map((l) => l.trim());
  const body = lines.filter((l) => l && !/^[#;!*'"/%_]/.test(l));
  // "10,5<tab>100" or "10,5;100": commas are decimal marks when another separator is present and no dots are.
  const decimalComma = body.filter((l) => /^-?\d+,\d+\s*[;\t ]\s*-?\d+(,\d+)?\s*([;\t ].*)?$/.test(l)).length > body.length / 2;
  const x: number[] = [];
  const y: number[] = [];
  let skipped = 0;
  for (const line of body) {
    const parts = (decimalComma ? line.replace(/,/g, '.').split(/[;\s]+/) : line.split(/[,;\s]+/)).filter(Boolean);
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (parts.length >= 2 && Number.isFinite(a) && Number.isFinite(b)) {
      x.push(a);
      y.push(b);
    } else if (x.length) skipped++;
  }
  if (!x.length) throw new Error('No numeric angle and intensity columns were found.');
  const wave = /wavelength[^\d\n]{0,20}(\d\.\d{3,})/i.exec(text.slice(0, 5000));
  return finish({
    name, x, y,
    radiation: wave ? radiationFor(Number(wave[1])) : undefined,
    notes: skipped ? [`${skipped} line${skipped > 1 ? 's' : ''} inside the data could not be read and ${skipped > 1 ? 'were' : 'was'} skipped.`] : undefined,
  });
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The XML in this file is damaged.');
  return doc;
}
const all = (e: Document | Element, tag: string) => Array.from(e.getElementsByTagNameNS('*', tag));
const numbers = (s: string | null | undefined) => (s ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);

/** PANalytical / Malvern XRDML. */
export function parseXrdml(text: string, name: string): Pattern[] {
  const doc = parseXml(text);
  const wave = (tag: string) => Number(all(doc, tag)[0]?.textContent);
  const radiation = radiationFor(wave('kAlpha1'), wave('kAlpha2'), Number(all(doc, 'ratioKAlpha2KAlpha1')[0]?.textContent) || undefined);
  const scans = all(doc, 'scan').flatMap((scan) => {
    const points = all(scan, 'dataPoints')[0];
    if (!points) return [];
    const positions = all(points, 'positions').find((p) => p.getAttribute('axis') === '2Theta');
    const intensities = all(points, 'intensities')[0];
    const counts = numbers((intensities ?? all(points, 'counts')[0])?.textContent);
    if (!positions || !counts.length) return [];
    // Raw counts need the attenuator factor; <intensities> already include it.
    const factors = intensities ? [] : numbers(all(points, 'beamAttenuationFactors')[0]?.textContent);
    const y = counts.map((v, i) => v * (factors[i] ?? 1));
    const list = numbers(all(positions, 'listPositions')[0]?.textContent);
    const from = Number(all(positions, 'startPosition')[0]?.textContent);
    const to = Number(all(positions, 'endPosition')[0]?.textContent);
    const x = list.length === y.length ? list : y.map((_, i) => from + ((to - from) * i) / Math.max(1, y.length - 1));
    return x.every(Number.isFinite) && y.every(Number.isFinite) ? [{ x, y }] : [];
  });
  return named(scans.map((s) => ({ ...s, name, radiation })), 'No 2θ scan was found in this XRDML file.');
}

/** Rigaku RAS text. */
export function parseRas(text: string, name: string): Pattern[] {
  const header = (key: string, part: string) => Number(new RegExp(`\\*${key}\\s+"?([\\d.eE+-]+)`).exec(part)?.[1]);
  const blocks = text.split('*RAS_INT_START').slice(1);
  const heads = text.split('*RAS_HEADER_START').slice(1);
  return named(
    blocks.map((b, i) => {
      const x: number[] = [];
      const y: number[] = [];
      for (const line of b.split('*RAS_INT_END')[0].split(/\r?\n/)) {
        const [a, c, f] = numbers(line);
        if (Number.isFinite(a) && Number.isFinite(c)) {
          x.push(a);
          y.push(c * (Number.isFinite(f) ? f : 1));
        }
      }
      const h = heads[i] ?? heads[0] ?? '';
      return { name, x, y, radiation: radiationFor(header('HW_XG_WAVE_LENGTH_ALPHA1', h), header('HW_XG_WAVE_LENGTH_ALPHA2', h)) };
    }),
    'No intensity block was found in this RAS file.'
  );
}

/** Bruker / Siemens binary RAW, versions 1 to 3. */
export function parseBrukerRaw(bytes: Uint8Array, name: string): Pattern[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = strFromU8(bytes.slice(0, 7), true);
  const out: Pattern[] = [];
  const read = (offset: number, count: number, start: number, step: number, radiation: Pattern['radiation']) => {
    if (count < 1 || offset + 4 * count > v.byteLength) throw new Error('This RAW file is truncated or damaged.');
    const y = Array.from({ length: count }, (_, i) => v.getFloat32(offset + 4 * i, true));
    out.push({ name, x: y.map((_, i) => start + i * step), y, radiation });
    return offset + 4 * count;
  };
  try {
    if (magic === 'RAW1.01') {
      const ranges = v.getUint32(12, true);
      const radiation = radiationFor(v.getFloat64(624, true), v.getFloat64(632, true), v.getFloat64(648, true));
      let at = 712;
      for (let r = 0; r < ranges; r++) {
        const head = v.getUint32(at, true);
        const steps = v.getUint32(at + 4, true);
        const start = v.getFloat64(at + 16, true);
        const step = v.getFloat64(at + 176, true);
        at = read(at + head + v.getUint32(at + 256, true), steps, start, step, radiation);
      }
    } else if (magic.startsWith('RAW2')) {
      const ranges = v.getUint16(4, true);
      const radiation = radiationFor(v.getFloat32(190, true), v.getFloat32(194, true), v.getFloat32(198, true));
      let at = 256;
      for (let r = 0; r < ranges; r++) {
        const head = v.getUint16(at, true);
        at = read(at + head, v.getUint16(at + 2, true), v.getFloat32(at + 16, true), v.getFloat32(at + 12, true), radiation);
      }
    } else if (magic.startsWith('RAW ')) {
      let at = 4;
      for (let more = 1; more > 0; ) {
        if (out.length && strFromU8(bytes.slice(at, at + 4), true) === 'RAW ') at += 4;
        const steps = v.getUint32(at, true);
        const radiation = radiationFor(v.getFloat32(at + 68, true), v.getFloat32(at + 72, true));
        more = v.getUint32(at + 148, true);
        at = read(at + 152, steps, v.getFloat32(at + 20, true), v.getFloat32(at + 8, true), radiation);
      }
    } else throw new Error('This RAW variant is not supported. Export the scan as .xy, .csv or .xrdml instead.');
  } catch (e) {
    if (e instanceof RangeError) throw new Error('This RAW file is truncated or damaged.');
    throw e;
  }
  return named(out, 'No scan was found in this RAW file.');
}

/** Bruker BRML: a zip archive with one XML file per scan. */
export function parseBrml(bytes: Uint8Array, name: string): Pattern[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /RawData\d*\.xml$/i.test(f.name) && f.originalSize < 2 * MAX_BYTES });
  } catch {
    throw new Error('This BRML archive could not be opened.');
  }
  const scans = Object.keys(files).sort().flatMap((key) => {
    const doc = parseXml(strFromU8(files[key]));
    const wave = (tag: string) => Number(all(doc, tag)[0]?.getAttribute('Value'));
    const radiation = radiationFor(wave('WaveLengthAlpha1'), wave('WaveLengthAlpha2'), wave('WaveLengthRatio') || undefined);
    return all(doc, 'DataRoute').flatMap((route) => {
      const rows = all(route, 'Datum').map((d) => numbers(d.textContent)).filter((r) => r.length > 2 && r.every(Number.isFinite));
      const axes = all(route, 'ScanAxisInfo');
      const index = axes.findIndex((a) => /^TwoTheta$/i.test(a.getAttribute('AxisId') ?? ''));
      const value = (tag: string) => Number(all(axes[index] ?? route, tag)[0]?.textContent);
      if (!rows.length || (axes.length && index < 0)) return [];
      if (rows.length === 1) {
        // A still or fast scan stores the whole pattern in one record.
        const start = value('Start');
        const step = value('Increment');
        const count = Math.round((value('Stop') - start) / step) + 1;
        const y = rows[0].slice(-count);
        return count > 4 && y.length === count ? [{ name, x: y.map((_, i) => start + i * step), y, radiation }] : [];
      }
      // Columns: planned time, measured time, scan axes in order, counts.
      const col = 2 + Math.max(0, index);
      return [{ name, x: rows.map((r) => r[col]), y: rows.map((r) => r[r.length - 1]), radiation }];
    });
  });
  return named(scans, 'No 2θ scan was found in this BRML file.');
}

function named(list: Pattern[], message: string): Pattern[] {
  const usable = list.filter((p) => p.x.length >= 5);
  if (!usable.length) throw new Error(message);
  return usable.map((p, i) => finish(usable.length > 1 ? { ...p, name: `${p.name} (scan ${i + 1})` } : p));
}

/** Read any supported file. The content decides the format; the extension is only a hint. */
export function parseFile(name: string, bytes: Uint8Array): Pattern[] {
  if (!bytes.length) throw new Error('The file is empty.');
  if (bytes.length > MAX_BYTES) throw new Error('The file is larger than 100 MB.');
  const label = name.replace(/\.[^.]+$/, '') || name;
  const head = strFromU8(bytes.slice(0, 2000), true);
  if (head.startsWith('PK')) return parseBrml(bytes, label);
  if (head.startsWith('RAW')) return parseBrukerRaw(bytes, label);
  const text =
    bytes[0] === 0xff && bytes[1] === 0xfe ? new TextDecoder('utf-16le').decode(bytes) : new TextDecoder().decode(bytes);
  if (/<xrdMeasurements/i.test(text.slice(0, 5000))) return parseXrdml(text, label);
  if (text.includes('*RAS_INT_START')) return parseRas(text, label);
  if (head.includes('\0') && !(bytes[0] === 0xff)) throw new Error('This binary format is not supported. Export the scan as .xy, .csv or .xrdml instead.');
  return [parseText(text, label)];
}
