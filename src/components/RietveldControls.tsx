import React from 'react';
import { ProcessingParams, CrystalStructure } from '../types';
import { Card } from './ui/card';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { parseCIF } from '../utils/cifParser';

interface RietveldControlsProps {
  params: ProcessingParams;
  onParamsChange: (params: ProcessingParams) => void;
  onRunRefinement: () => void;
}

export const RietveldControls: React.FC<RietveldControlsProps> = ({
  params,
  onParamsChange,
  onRunRefinement,
}) => {
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const text = await file.text();
      const structure = parseCIF(text);
      onParamsChange({
        ...params,
        rietveld: {
          ...params.rietveld,
          cifContent: text,
          structure,
        },
      });
    }
  };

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

      {params.rietveld.structure && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Lattice: a={params.rietveld.structure.a.toFixed(3)}, b={params.rietveld.structure.b.toFixed(3)}, c={params.rietveld.structure.c.toFixed(3)}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox 
              id="refine-enabled" 
              checked={params.rietveld.enabled} 
              onCheckedChange={(checked) => onParamsChange({
                ...params,
                rietveld: { ...params.rietveld, enabled: !!checked }
              })} 
            />
            <label htmlFor="refine-enabled" className="text-sm">Show it on the chart</label>
          </div>
          
          <Button 
            className="w-full" 
            onClick={onRunRefinement}
            disabled={!params.rietveld.cifContent}
          >
            Run the refinement
          </Button>
          
          {params.rietveld.rwp !== undefined && (
            <p className="text-sm font-medium">
              Misfit (Rwp): {(params.rietveld.rwp * 100).toFixed(2)}%
            </p>
          )}
        </div>
      )}
    </Card>
  );
};
