import React from 'react';
import { ProcessingParams } from '../types';
import { Card } from './ui/card';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { parseCIF } from '../utils/cifParser';
import { systemOf } from '../utils/xrdSimulator';

interface RietveldControlsProps {
  params: ProcessingParams;
  onParamsChange: (params: ProcessingParams) => void;
  onRunRefinement: () => void;
  /** False until a sample is loaded and shown. */
  hasSample: boolean;
}

const CELL = [['a', 'a', 'Å'], ['b', 'b', 'Å'], ['c', 'c', 'Å'], ['alpha', 'α', '°'], ['beta', 'β', '°'], ['gamma', 'γ', '°']] as const;

/** 5.43098 ± 0.00006, with as many digits as the error allows. */
function withError(value: number, error: number | undefined): string {
  if (!error || !Number.isFinite(error)) return value.toFixed(4);
  const digits = Math.min(6, Math.max(0, 1 - Math.floor(Math.log10(error))));
  return `${value.toFixed(digits)} ± ${error.toFixed(digits)}`;
}

export const RietveldControls: React.FC<RietveldControlsProps> = ({ params, onParamsChange, onRunRefinement, hasSample }) => {
  const { structure, result, problem, enabled } = params.rietveld;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const cifContent = await file.text();
    try {
      onParamsChange({ ...params, rietveld: { enabled: false, cifContent, structure: parseCIF(cifContent) } });
    } catch (error) {
      onParamsChange({ ...params, rietveld: { enabled: false, problem: error instanceof Error ? error.message : String(error) } });
    }
  };

  // Numbers that symmetry fixes, such as b in a cubic cell, are left out.
  const refined = result ? CELL.filter(([key]) => result.cellErrors[key] !== undefined && !(key === 'b' && result.refinedStructure.a === result.refinedStructure.b) && !(key === 'c' && result.refinedStructure.a === result.refinedStructure.c) && !((key === 'beta' || key === 'gamma') && result.refinedStructure.alpha === result.refinedStructure[key])) : [];

  return (
    <Card className="space-y-4 p-6">
      <h2 className="label">Rietveld refinement</h2>

      <div className="space-y-2">
        <label htmlFor="cif-file" className="block text-sm">Crystal structure, as a CIF file</label>
        <input
          id="cif-file"
          type="file"
          accept=".cif"
          onChange={handleFileChange}
          className="block w-full text-sm text-muted-foreground file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border-0 file:bg-primary file:px-3.5 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90"
        />
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}

      {structure && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {systemOf(structure)} cell{structure.spaceGroup ? `, ${structure.spaceGroup}` : ''}: a = {structure.a.toFixed(4)}, b = {structure.b.toFixed(4)}, c = {structure.c.toFixed(4)} Å
          </p>
          <Button className="w-full" onClick={onRunRefinement} disabled={!hasSample}>
            {result ? 'Run it again' : 'Run the refinement'}
          </Button>
          {!hasSample && <p className="text-sm text-muted-foreground">Open a sample pattern first.</p>}
        </div>
      )}

      {result && (
        <div className="space-y-3 border-t pt-4">
          <label htmlFor="refine-enabled" className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[15px]">
            <Checkbox id="refine-enabled" checked={enabled} onCheckedChange={(checked) => onParamsChange({ ...params, rietveld: { ...params.rietveld, enabled: !!checked } })} />
            Show it on the chart
          </label>
          {result.warnings.map((w) => <p key={w} className="rounded-md bg-[hsl(var(--gold)/0.16)] px-3 py-2 text-sm">{w}</p>)}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px] tabular-nums">
            {refined.map(([key, name, unit]) => (
              <React.Fragment key={key}>
                <dt className="text-muted-foreground">{name}</dt>
                <dd>{withError(result.refinedStructure[key], result.cellErrors[key])} {unit}</dd>
              </React.Fragment>
            ))}
            <dt className="text-muted-foreground">Rwp</dt>
            <dd>{(100 * result.rwp).toFixed(1)}%</dd>
            <dt className="text-muted-foreground">Best possible</dt>
            <dd>{(100 * result.rexp).toFixed(1)}%</dd>
            <dt className="text-muted-foreground">Zero shift</dt>
            <dd>{result.zero.toFixed(3)}°</dd>
            <dt className="text-muted-foreground">Peak width</dt>
            <dd>{result.width.toFixed(3)}°</dd>
          </dl>
          <p className="text-sm text-muted-foreground">Rwp is the misfit. The best possible value comes from counting noise, and only holds if the file has real counts.</p>
        </div>
      )}
    </Card>
  );
};
