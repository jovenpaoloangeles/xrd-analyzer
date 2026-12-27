import React from 'react';
import { ProcessingParams } from '../types';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "./ui/tooltip";

interface ProcessingControlsProps {
  params: ProcessingParams;
  onParamsChange: (params: ProcessingParams) => void;
}

export const ProcessingControls: React.FC<ProcessingControlsProps> = ({
  params,
  onParamsChange,
}) => {
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const handleChange = (section: keyof ProcessingParams, field: string, value: any) => {
    onParamsChange({
      ...params,
      [section]: {
        ...params[section],
        [field]: value,
      },
    });
  };

  return (
    <TooltipProvider>
      <div>
      <div>
        <h2 className="label">Processing</h2>
        <div className="mt-4 space-y-4">
          <div>
            <div className="mt-2 space-y-2">
              <label className="flex min-h-8 cursor-pointer items-center text-[15px]">
                <input
                  type="checkbox"
                  checked={params.smoothing.enabled}
                  onChange={(e) => handleChange('smoothing', 'enabled', e.target.checked)}
                  className="tick mr-2.5"
                />
                Smoothing
              </label>
              {params.smoothing.enabled && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="flex items-center gap-1 text-sm">
  Window size
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>Number of points used for smoothing window.</TooltipContent>
  </Tooltip>
</label>
                    <input
                      type="number"
                      value={params.smoothing.windowSize}
                      onChange={(e) => handleChange('smoothing', 'windowSize', parseInt(e.target.value))}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1 text-sm">
  Polynomial order
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>Order of the polynomial used for Savitzky-Golay smoothing.</TooltipContent>
  </Tooltip>
</label>
                    <input
                      type="number"
                      value={params.smoothing.polynomialOrder}
                      onChange={(e) => handleChange('smoothing', 'polynomialOrder', parseInt(e.target.value))}
                      className="field"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="mt-2 space-y-2">
              <label className="flex min-h-8 cursor-pointer items-center text-[15px]">
                <input
                  type="checkbox"
                  checked={params.background.enabled}
                  onChange={(e) => handleChange('background', 'enabled', e.target.checked)}
                  className="tick mr-2.5"
                />
                Subtract the background
              </label>
              {params.background.enabled && (
                <>
                  <select
                    value={params.background.method}
                    onChange={(e) => handleChange('background', 'method', e.target.value)}
                    className="field"
                  >
                    <option value="sliding">Sliding window</option>
                    <option value="spline">Spline fitting</option>
                    <option value="rollingBall">Rolling ball</option>
                  </select>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="flex items-center gap-1 text-sm">
  Window (°)
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>In degrees. Use at least five times the width of your peaks, or it takes part of them away.</TooltipContent>
  </Tooltip>
</label>
                      <input
                        type="number"
                        value={params.background.windowSize}
                        onChange={(e) => handleChange('background', 'windowSize', parseFloat(e.target.value))}
                        className="field"
                      />
                    </div>
                    {params.background.method === 'rollingBall' && (
                      <div>
                        <label className="flex items-center gap-1 text-sm">
  Smoothing
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>How many times the background curve is smoothed.</TooltipContent>
  </Tooltip>
</label>
                        <input
                          type="number"
                          value={params.background.iterations}
                          onChange={(e) => handleChange('background', 'iterations', parseInt(e.target.value))}
                          className="field"
                        />
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-[15px] font-medium">Comparing patterns</h3>
            <div className="mt-2 space-y-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1 text-sm">
                    Mode
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
                          <HelpCircle size={16} />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Overlay plots or stack them vertically (Waterfall).</TooltipContent>
                    </Tooltip>
                  </label>
                  <select
                    value={params.comparison.mode}
                    onChange={(e) => handleChange('comparison', 'mode', e.target.value)}
                    className="field"
                  >
                    <option value="overlay">Overlay</option>
                    <option value="waterfall">Waterfall</option>
                  </select>
                </div>
                {params.comparison.mode === 'waterfall' && (
                  <div>
                    <label className="flex items-center gap-1 text-sm">
                      Y-Offset
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
                            <HelpCircle size={16} />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>Vertical distance between stacked patterns.</TooltipContent>
                      </Tooltip>
                    </label>
                    <input
                      type="number"
                      value={params.comparison.offset}
                      onChange={(e) => handleChange('comparison', 'offset', parseInt(e.target.value))}
                      className="field"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-[15px] font-medium">Finding peaks</h3>
            <div className="mt-2 flex flex-col gap-2">
              <div>
                <div>
                  <div className="flex min-h-8 items-center gap-1 text-[15px]">
  <label className="flex cursor-pointer items-center gap-2.5">
    <input
    type="checkbox"
    checked={params.peaks.useMinHeight}
    onChange={(e) => handleChange('peaks', 'useMinHeight', e.target.checked)}
    className="tick"
  />
    Minimum height (%)
  </label>
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
          <HelpCircle size={16} />
        </span>
      </TooltipTrigger>
      <TooltipContent>Only peaks above this relative height (percent of max intensity) are detected.</TooltipContent>
    </Tooltip>
</div>
                  {params.peaks.useMinHeight && (
                    <input
                      type="number"
                      value={params.peaks.minHeight * 100}
                      onChange={(e) => handleChange('peaks', 'minHeight', parseFloat(e.target.value) / 100)}
                      className="field"
                    />
                  )}
                </div>
                <div>
                  <div className="flex min-h-8 items-center gap-1 text-[15px]">
  <label className="flex cursor-pointer items-center gap-2.5">
    <input
    type="checkbox"
    checked={params.peaks.useMinDistance}
    onChange={(e) => handleChange('peaks', 'useMinDistance', e.target.checked)}
    className="tick"
  />
    Minimum distance (°)
  </label>
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
          <HelpCircle size={16} />
        </span>
      </TooltipTrigger>
      <TooltipContent>Minimum angular distance between detected peaks.</TooltipContent>
    </Tooltip>
</div>
                  {params.peaks.useMinDistance && (
                    <input
                      type="number"
                      value={params.peaks.minDistance}
                      onChange={(e) => handleChange('peaks', 'minDistance', parseFloat(e.target.value))}
                      className="field"
                    />
                  )}
                </div>
                <div>
                  <div className="flex min-h-8 items-center gap-1 text-[15px]">
  <label className="flex cursor-pointer items-center gap-2.5">
    <input
    type="checkbox"
    checked={params.peaks.useMinProminence}
    onChange={(e) => handleChange('peaks', 'useMinProminence', e.target.checked)}
    className="tick"
  />
    Minimum prominence
  </label>
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
          <HelpCircle size={16} />
        </span>
      </TooltipTrigger>
      <TooltipContent>Only peaks with a prominence above this value are detected.</TooltipContent>
    </Tooltip>
</div>
                  {params.peaks.useMinProminence && (
                    <input
                      type="number"
                      value={params.peaks.minProminence}
                      onChange={(e) => handleChange('peaks', 'minProminence', parseFloat(e.target.value))}
                      className="field"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
          {/* Advanced Settings Accordion */}
          <div className="mt-6">
            <button
              type="button"
              className="flex min-h-9 w-full items-center justify-between rounded-md border border-input/60 bg-card px-3.5 text-sm font-medium [text-shadow:none] hover:bg-accent"
              onClick={() => setShowAdvanced(a => !a)}
              aria-expanded={showAdvanced}
            >
              Instrument
              <ChevronDown size={16} className={showAdvanced ? 'rotate-180' : undefined} aria-hidden="true" />
            </button>
            {showAdvanced && (
              <div className="mt-4 space-y-4">
                <label className="flex min-h-8 cursor-pointer items-center text-[15px]">
                  <input type="checkbox" checked={Boolean(params.peaks.kAlpha2)} onChange={(e) => handleChange('peaks', 'kAlpha2', e.target.checked)} className="tick mr-2.5" />
                  The beam has Kα2
                </label>
                <p className="text-sm text-muted-foreground">Most lab instruments have it, unless a monochromator takes it out. Without this, peaks at high angles look too wide.</p>
                <div>
                  <label className="flex items-center gap-1 text-sm">
  Instrument broadening (°)
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>The width of a peak from large, perfect crystals on your instrument, in degrees 2θ. Measure it with a standard such as LaB₆ or silicon. It is taken off before crystallite sizes are worked out.</TooltipContent>
  </Tooltip>
</label>
                  <input
                    type="number"
                    value={params.peaks.instrumentBroadening}
                    onChange={(e) => handleChange('peaks', 'instrumentBroadening', parseFloat(e.target.value))}
                    className="field"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1 text-sm">
  Wavelength (Å)
  <Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="cursor-pointer text-muted-foreground hover:text-foreground">
        <HelpCircle size={16} />
      </span>
    </TooltipTrigger>
    <TooltipContent>Kα1 of your X-ray tube. Copper is 1.5406.</TooltipContent>
  </Tooltip>
</label>
                  <input
                    type="number"
                    value={params.peaks.wavelength}
                    onChange={(e) => handleChange('peaks', 'wavelength', parseFloat(e.target.value))}
                    className="field"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </TooltipProvider>
  );
};