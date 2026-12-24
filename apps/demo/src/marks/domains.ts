// Fixed review ranges keep the same observations at the same scale on both sides.
// Production examples continue to use automatic domains.
export function comparisonDomains(kind: string): { x: [number, number]; y: [number, number] } {
  switch (kind) {
    case "line": return { x: [0, 43], y: [40, 75] };
    case "area": return { x: [0, 43], y: [18, 50] };
    case "bar": return { x: [-1, 44], y: [18, 42] };
    case "scatter": return { x: [-1, 44], y: [68, 90] };
    case "horizontal": return { x: [0, 32], y: [-0.5, 3.5] };
    case "grouped": return { x: [-0.5, 3.5], y: [0, 32] };
    case "stacked": return { x: [-0.5, 3.5], y: [0, 50] };
    case "percent": return { x: [-0.5, 3.5], y: [0, 1] };
    case "heatmap": return { x: [-0.5, 1.5], y: [-0.5, 1.5] };
    case "candlestick": case "ohlc": return { x: [0.7, 4.3], y: [0, 50] };
    default: return { x: [-0.5, 3.5], y: [0, 50] };
  }
}
