import { Loader2 } from 'lucide-react';
import React, { useState, useCallback } from 'react';
import { Card } from "./components/ui/card";
import { Button } from "./components/ui/button";
import { AnalysisResultsCard } from "./components/AnalysisResultsCard";

import { Checkbox } from "./components/ui/checkbox";

import { DataInput } from './components/DataInput';
import { XRDChartPlotly } from "./components/XRDChartPlotly";
import { ProcessingControls } from './components/ProcessingControls';
import { RietveldControls } from './components/RietveldControls';
import { NotificationProvider } from './components/NotificationContext';
import { GlobalNotification } from './components/GlobalNotification';
import About from './components/About';
import { XRDData, ProcessedData, DataSet, ProcessingParams } from './types';
import { subtractBackground, smoothData, findPeaks } from './utils/dataProcessing';
import { matchPeaks, PeakMatch } from './utils/peakMatching';
import { HashRouter, NavLink, Routes, Route } from 'react-router-dom';
import { SiteHeader } from './brand/SiteHeader';
import { StippleBackground } from './brand/StippleBackground';
import { useTheme } from './brand/useTheme';
import { colorName, resolveColor } from './chartTheme';


const defaultProcessingParams: ProcessingParams = {
  smoothing: { enabled: false, windowSize: 5, polynomialOrder: 2 },
  background: { enabled: false, method: 'sliding', windowSize: 20, iterations: 3 },
  peaks: {
    minHeight: 0.1,
    minDistance: 0.5,
    minProminence: 10,
    instrumentBroadening: 0.1,
    wavelength: 1.5406,
    useMinHeight: false,
    useMinDistance: false,
    useMinProminence: false,
  },
  comparison: {
    mode: 'overlay',
    offset: 50,
  },
  rietveld: {
    enabled: false,
  },
};

function App() {
  const { theme, toggleTheme } = useTheme();
  const [datasets, setDatasets] = useState<DataSet[]>([]);
  const [dataInputCollapsed, setDataInputCollapsed] = useState(false);
  const [processingParams, setProcessingParams] = useState<ProcessingParams>(defaultProcessingParams);
  const [peakMatches, setPeakMatches] = useState<PeakMatch[]>([]);
  const [loading, setLoading] = useState(false);

  const processData = useCallback((data: XRDData[]): ProcessedData[] => {
    let processed = data.map(d => ({ ...d }));
    processed = smoothData(processed, processingParams);
    processed = subtractBackground(processed, processingParams);
    return processed;
  }, [processingParams]);

  const handleDataLoaded = useCallback(
    (newData: XRDData[], name: string, type: 'sample' | 'reference') => {
      const processedData = processData(newData);
      const detectedPeaks = findPeaks(processedData, processingParams);
      setDatasets(prev => [
        ...prev,
        {
          id: `${type}-${Date.now()}`,
          name,
          type,
          color: colorName(prev.length),
          data: processedData,
          peaks: detectedPeaks,
          visible: true,
        },
      ]);
      if (type === 'sample') setDataInputCollapsed(true);
    },
    [processData, processingParams]
  );

  const handleParamsChange = useCallback((newParams: ProcessingParams) => {
    setProcessingParams(newParams);
    setLoading(true);
    setDatasets(prev => prev.map(dataset => {
      const processedData = processData(dataset.data);
      const detectedPeaks = findPeaks(processedData, newParams);
      return { ...dataset, data: processedData, peaks: detectedPeaks };
    }));
    setTimeout(() => setLoading(false), 300); // Give spinner a chance to show
  }, [processData]);

  const runRefinement = useCallback(() => {
    const sample = datasets.find(d => d.type === 'sample' && d.visible);
    if (!sample || !processingParams.rietveld.structure) return;

    setLoading(true);
    const worker = new Worker(new URL('./workers/refinement.worker.ts', import.meta.url), { type: 'module' });
    
    worker.postMessage({
      experimentalData: sample.data,
      structure: processingParams.rietveld.structure,
      wavelength: processingParams.peaks.wavelength,
      paramsToRefine: ['a', 'scale']
    });

    worker.onmessage = (e) => {
      const { calculatedIntensity, refinedStructure, rwp } = e.data;
      setProcessingParams(prev => ({
        ...prev,
        rietveld: {
          ...prev.rietveld,
          refinedIntensity: calculatedIntensity,
          rwp,
          structure: refinedStructure,
          enabled: true
        }
      }));
      setLoading(false);
      worker.terminate();
    };

    worker.onerror = (err) => {
      console.error("Worker error", err);
      setLoading(false);
      worker.terminate();
    };
  }, [datasets, processingParams]);

  // Extra safety: always reprocess datasets when processingParams changes
  React.useEffect(() => {
    setLoading(true);
    setDatasets(prev => prev.map(dataset => {
      const processedData = processData(dataset.data);
      const detectedPeaks = findPeaks(processedData, processingParams);
      return { ...dataset, data: processedData, peaks: detectedPeaks };
    }));
    setTimeout(() => setLoading(false), 300);
    // eslint-disable-next-line
  }, [processingParams]);

  // Compute matches whenever visible datasets change
  React.useEffect(() => {
    const visible = datasets.filter(d => d.visible);
    setPeakMatches(matchPeaks(visible.filter(d => d.type === 'sample'), visible.filter(d => d.type === 'reference')));
  }, [datasets]);

  const visible = datasets.filter(d => d.visible);

  return (
    <NotificationProvider>
      <GlobalNotification />
      <HashRouter>
        <StippleBackground theme={theme} />
        <div className="relative mx-auto max-w-[1560px] px-4 py-4 sm:py-12">
          <SiteHeader
            tool="xrd"
            description="Plot X-ray diffraction data, find its peaks, compare it with a reference pattern, and refine a structure. Your files stay on your computer."
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <nav className="glass mb-6 flex px-2" aria-label="Pages">
            <NavLink to="/" end className="site-tab">Analyzer</NavLink>
            <NavLink to="/about" className="site-tab">Guide</NavLink>
          </nav>
          <Routes>
            <Route path="/" element={
              <main className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[304px_minmax(0,1fr)]">
                <div className="grid min-w-0 gap-6 lg:order-last">
                  <Card className="p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="label">Data</h2>
                      {datasets.length > 0 && (
                        <Button variant={dataInputCollapsed ? 'default' : 'outline'} onClick={() => setDataInputCollapsed(c => !c)}>
                          {dataInputCollapsed ? 'Open another pattern' : 'Hide'}
                        </Button>
                      )}
                    </div>
                    {!dataInputCollapsed && (
                      <div className="mt-5">
                        <DataInput
                          onDataLoaded={handleDataLoaded}
                          hasSample={datasets.some(ds => ds.type === 'sample')}
                          hasReference={datasets.some(ds => ds.type === 'reference')}
                          onAddSample={() => setDataInputCollapsed(false)}
                          onAddReference={() => setDataInputCollapsed(false)}
                        />
                      </div>
                    )}
                    {datasets.length > 0 && (
                      <ul className="mt-4 flex flex-wrap gap-x-7 gap-y-2">
                        {datasets.map(dataset => (
                          <li key={dataset.id}>
                            <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[15px]">
                              <Checkbox checked={dataset.visible} onCheckedChange={() => setDatasets(prev => prev.map(d => d.id === dataset.id ? { ...d, visible: !d.visible } : d))} />
                              <span className="h-[3px] w-4 rounded-full" style={{ background: resolveColor(dataset.color, theme) }} />
                              {dataset.name}
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>

                  {visible.length > 0 && (
                    <Card className="p-6">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <h2 className="label">Pattern</h2>
                        <Button variant="outline" onClick={() => import('./utils/exportCSV').then(mod => mod.exportDatasetsToCSV(visible))}>
                          Save CSV
                        </Button>
                      </div>
                      <div className="relative">
                        <XRDChartPlotly datasets={visible} peakMatches={peakMatches} params={processingParams} theme={theme} />
                        {loading && (
                          <div className="absolute inset-0 z-20 flex items-center justify-center bg-card/60">
                            <Loader2 className="h-8 w-8 animate-spin" aria-label="Working" />
                          </div>
                        )}
                      </div>
                      {peakMatches.length > 0 && (
                        <div className="mt-6">
                          <h2 className="label">Peaks that match the reference</h2>
                          <div className="mt-2 overflow-x-auto">
                            <table className="w-full whitespace-nowrap text-[15px] tabular-nums">
                              <thead>
                                <tr className="text-sm text-muted-foreground">
                                  {['Sample', 'Reference', 'Sample peak (°2θ)', 'Reference peak (°2θ)', 'Difference (°2θ)'].map(name => <th key={name} className="border-b py-2 pr-4 text-left font-normal">{name}</th>)}
                                </tr>
                              </thead>
                              <tbody>
                                {peakMatches.map((m, i) => (
                                  <tr key={i}>
                                    {[m.sampleDataset, m.referenceDataset, m.samplePeak.angle.toFixed(2), m.referencePeak.angle.toFixed(2), m.delta.toFixed(3)].map((value, j) => <td key={j} className="border-b py-2 pr-4">{value}</td>)}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </Card>
                  )}

                  {datasets.length > 0 && (
                    <Card className="px-6 pb-2 pt-6">
                      <h2 className="label">Peaks found</h2>
                      {datasets.map(dataset => (
                        <AnalysisResultsCard key={dataset.id} dataset={dataset} />
                      ))}
                    </Card>
                  )}
                </div>
                <aside className="grid min-w-0 gap-6" aria-label="Settings">
                  <Card className="p-6">
                    <ProcessingControls params={processingParams} onParamsChange={handleParamsChange} />
                  </Card>
                  <RietveldControls
                    params={processingParams}
                    onParamsChange={handleParamsChange}
                    onRunRefinement={runRefinement}
                  />
                </aside>
              </main>
            } />
            <Route path="/about" element={<About />} />
          </Routes>
        </div>
      </HashRouter>
    </NotificationProvider>
  );
}

export default App;
