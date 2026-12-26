declare module 'plotly.js-basic-dist-min' {
  type Data = Record<string, unknown>;
  const Plotly: {
    react(el: HTMLElement, data: Data[], layout: Data, config?: Data): Promise<void>;
    purge(el: HTMLElement): void;
    toImage(figure: { data: Data[]; layout: Data }, options: { format: string; width: number; height: number; scale?: number }): Promise<string>;
    Plots: { resize(el: HTMLElement): void };
  };
  export default Plotly;
}
