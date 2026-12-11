/**
 * Design System 2.0 chart kit: an axis whose ticks are numbers a person would say (3,000 · 3,500 · 4,000), never the
 * data's own extremes (2,808 · 3,457 · 4,105). The axis starts at zero unless every value is far from it; then it
 * starts at a round number just under the lowest value, and the lowest tick says so.
 */
export interface NiceScale {
  base: number;
  top: number;
  /** From `base` up to `top`, evenly spaced. */
  ticks: number[];
}

const STEPS = [1, 2, 2.5, 5, 10];

export function niceScale(low: number, high: number, intervals = 2): NiceScale {
  const ceiling = Math.max(high, low);
  // zero is the honest start; leaving it is allowed only when the line would otherwise be flat against the top
  const from = low < 0 || low > ceiling * 0.6 ? low : 0;
  const span = ceiling - from;
  if (!(span > 0)) {
    const lone = ceiling > 0 ? ceiling : 1;
    return { base: 0, top: lone, ticks: [0, lone] };
  }
  const rough = span / Math.max(1, intervals);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = (STEPS.find((s) => s * magnitude >= rough) ?? 10) * magnitude;
  const base = Math.floor(from / step) * step;
  const count = Math.max(1, Math.ceil((ceiling - base) / step - 1e-9));
  // toPrecision: 0.1 + 0.2 must be written as 0.3
  const ticks = Array.from({ length: count + 1 }, (_, i) =>
    Number((base + i * step).toPrecision(12)),
  );
  return { base, top: ticks[count]!, ticks };
}
