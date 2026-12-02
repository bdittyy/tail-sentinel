import type { OhlcvPoint } from "../lib/dashboard/present";
import { formatUsd } from "../lib/dashboard/format";

export function OhlcvChart({ points }: { points: OhlcvPoint[] }) {
  if (points.length < 2) {
    return <p className="text-sm text-slate-400">No candle path in the saved evidence.</p>;
  }
  const closes = points.map((point) => point.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const width = 640;
  const height = 160;
  const pad = 12;
  // Keep a tiny move from looking like a crash. The caption still shows the real high and low.
  const span = Math.max(max - min, Math.abs(max) * 0.08, 1e-9);
  const mid = (max + min) / 2;
  const low = mid - span / 2;
  const high = mid + span / 2;
  const coords = points.map((point, index) => {
    const x = pad + (index / (points.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (point.close - low) / (high - low)) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const rising = closes[closes.length - 1]! >= closes[0]!;
  const stroke = rising ? "#6ee7b7" : "#fda4af";

  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Close prices from the saved OHLCV response">
        <polyline fill="none" stroke={stroke} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={coords.join(" ")} />
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-slate-400">
        <span>Low {formatUsd(min)}</span>
        <span>High {formatUsd(max)}</span>
      </figcaption>
    </figure>
  );
}
