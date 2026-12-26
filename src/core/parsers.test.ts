import { strToU8, zipSync } from 'fflate';
import { parseFile, parseText } from './parsers';
import { radiationFor } from './radiation';

const file = (name: string, text: string) => parseFile(name, strToU8(text));
const X = [20, 20.5, 21, 21.5, 22, 22.5];
const Y = [5, 6, 50, 7, 5, 4];

describe('text', () => {
  it.each([
    ['spaces', X.map((x, i) => `  ${x}   ${Y[i]}`).join('\n')],
    ['commas with header', '2theta,counts\r\n' + X.map((x, i) => `${x},${Y[i]}`).join('\r\n')],
    ['three columns', X.map((x, i) => `${x}\t${Y[i]}\t2.2`).join('\n')],
    ['comments', '# 40 kV 30 mA\n##NAMES=Gold\n' + X.map((x, i) => `${x}, ${Y[i]}`).join('\n') + '\n##END='],
    ['decimal commas, semicolons', X.map((x, i) => `${x.toFixed(2).replace('.', ',')};${Y[i]}`).join('\n')],
    ['decimal commas, tabs', X.map((x, i) => `${x.toFixed(2).replace('.', ',')}\t${Y[i]},0`).join('\n')],
    ['descending order', [...X].reverse().map((x, i) => `${x} ${Y[5 - i]}`).join('\n')],
  ])('reads %s', (_, text) => expect(parseText(text, 'a')).toMatchObject({ x: X, y: Y }));
  it('averages repeated angles and reports unreadable lines', () => {
    const p = parseText('1 2\n1 4\n2 5\n3 x\n3 5\n4 5\n5 5\n', 'a');
    expect(p.y[0]).toBe(3);
    expect(p.notes?.[0]).toMatch(/1 line/);
  });
  it('explains failures', () => {
    expect(() => parseText('hello\nworld', 'a')).toThrow(/No numeric/);
    expect(() => parseText('1 2\n2 3', 'a')).toThrow(/five/);
    expect(() => parseText([1, 2, 3, 4, 500].map((v) => `${v} 1`).join('\n'), 'a')).toThrow(/2θ/);
    expect(() => parseFile('a.xy', new Uint8Array())).toThrow(/empty/);
    expect(() => parseFile('a.bin', new Uint8Array([1, 0, 2, 0, 3]))).toThrow(/binary/);
  });
});

it('reads XRDML with attenuation and wavelength', () => {
  const [p] = file('s.xrdml', `<?xml version="1.0"?><xrdMeasurements xmlns="http://www.xrdml.com/XRDMeasurement/2.0"><xrdMeasurement><usedWavelength><kAlpha1>1.5405980</kAlpha1><kAlpha2>1.5444260</kAlpha2><ratioKAlpha2KAlpha1>0.5</ratioKAlpha2KAlpha1></usedWavelength><scan><dataPoints><positions axis="2Theta" unit="deg"><startPosition>20</startPosition><endPosition>22.5</endPosition></positions><positions axis="Omega"><startPosition>10</startPosition><endPosition>11</endPosition></positions><beamAttenuationFactors>1 1 10 1 1 1</beamAttenuationFactors><counts>5 6 5 7 5 4</counts></dataPoints></scan></xrdMeasurement></xrdMeasurements>`);
  expect(p).toMatchObject({ name: 's', x: X, y: Y });
  expect(p.radiation?.name).toBe('Cu Kα');
  expect(() => file('s.xrdml', '<xrdMeasurements><broken')).toThrow(/damaged/);
});

it('reads every scan of a RAS file', () => {
  const scan = `*RAS_HEADER_START\n*HW_XG_WAVE_LENGTH_ALPHA1 "1.788965"\n*HW_XG_WAVE_LENGTH_ALPHA2 "1.792850"\n*RAS_HEADER_END\n*RAS_INT_START\n${X.map((x, i) => `${x} ${Y[i] / 2} 2.0`).join('\n')}\n*RAS_INT_END\n`;
  const p = file('r.ras', `*RAS_DATA_START\n${scan}${scan}*RAS_DATA_END`);
  expect(p.map((q) => q.name)).toEqual(['r (scan 1)', 'r (scan 2)']);
  expect(p[0]).toMatchObject({ x: X, y: Y });
  expect(p[0].radiation?.name).toBe('Co Kα');
});

describe('Bruker RAW', () => {
  const make = (size: number, write: (v: DataView) => void, magic: string) => {
    const b = new Uint8Array(size);
    b.set(strToU8(magic));
    const v = new DataView(b.buffer);
    write(v);
    Y.forEach((y, i) => v.setFloat32(size - 24 + 4 * i, y, true));
    return b;
  };
  it('version 3', () => {
    const b = make(712 + 304 + 16 + 24, (v) => {
      v.setUint32(12, 1, true);
      v.setFloat64(624, 1.540598, true);
      v.setFloat64(632, 1.544426, true);
      v.setFloat64(648, 0.5, true);
      v.setUint32(712, 304, true);
      v.setUint32(716, 6, true);
      v.setFloat64(728, 20, true);
      v.setFloat64(888, 0.5, true);
      v.setUint32(968, 16, true);
    }, 'RAW1.01');
    const [p] = parseFile('b.raw', b);
    expect(p).toMatchObject({ x: X, y: Y });
    expect(p.radiation?.ka2).toBeCloseTo(1.5444, 3);
    expect(() => parseFile('b.raw', b.slice(0, 900))).toThrow(/truncated/);
  });
  it('version 2', () => {
    expect(parseFile('b.raw', make(256 + 60 + 24, (v) => {
      v.setUint16(4, 1, true);
      v.setFloat32(190, 1.5406, true);
      v.setUint16(256, 60, true);
      v.setUint16(258, 6, true);
      v.setFloat32(268, 0.5, true);
      v.setFloat32(272, 20, true);
    }, 'RAW2'))[0]).toMatchObject({ x: X, y: Y });
  });
  it('version 1', () => {
    expect(parseFile('b.raw', make(4 + 152 + 24, (v) => {
      v.setUint32(4, 6, true);
      v.setFloat32(12, 0.5, true);
      v.setFloat32(24, 20, true);
    }, 'RAW '))[0]).toMatchObject({ x: X, y: Y });
  });
  it('unknown version', () => expect(() => parseFile('b.raw', strToU8('RAW4.00' + ' '.repeat(100)))).toThrow(/not supported/));
});

it('reads BRML', () => {
  const xml = `<RawData><FixedInformation><WaveLengthAlpha1 Value="1.5406"/><WaveLengthAlpha2 Value="1.54439"/></FixedInformation><DataRoutes><DataRoute><ScanInformation><ScanAxes><ScanAxisInfo AxisId="TwoTheta"><Start>20</Start></ScanAxisInfo><ScanAxisInfo AxisId="Theta"><Start>10</Start></ScanAxisInfo></ScanAxes></ScanInformation>${X.map((x, i) => `<Datum>0.5,1,${x},${x / 2},${Y[i]}</Datum>`).join('')}</DataRoute></DataRoutes></RawData>`;
  const [p] = parseFile('b.brml', zipSync({ 'Experiment0/RawData0.xml': strToU8(xml), 'Experiment0/other.xml': strToU8('<x/>') }));
  expect(p).toMatchObject({ name: 'b', x: X, y: Y });
  expect(p.radiation?.name).toBe('Cu Kα');
  expect(() => parseFile('b.brml', zipSync({ 'a.txt': strToU8('x') }))).toThrow(/No 2θ scan/);
});

it('recognises wavelengths', () => {
  expect(radiationFor(1.5406)?.name).toBe('Cu Kα1 only');
  expect(radiationFor(0.4137)).toEqual({ name: 'Custom', ka1: 0.4137 });
  expect(radiationFor(NaN)).toBeUndefined();
});
