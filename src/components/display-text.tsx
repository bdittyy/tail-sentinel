import { displayParts, relativeTime } from "../lib/dashboard/display";

export function TimeLabel({ iso, now }: { iso: string | null | undefined; now: number }) {
  const when = relativeTime(iso, now);
  if (!when) return <span className="metric">—</span>;
  return (
    <time className="metric text-cream" dateTime={when.iso} title={when.title}>
      {when.label}
    </time>
  );
}

/** Renders a memo or card sentence. The stored string is not rewritten. */
export function DisplayText({ text, now }: { text: string; now: number }) {
  const parts = displayParts(text, now);
  return (
    <>
      {parts.map((part, index) => {
        if (part.kind === "time") {
          return (
            <time key={index} className="metric text-cream" dateTime={part.iso} title={part.title}>
              {part.label}
            </time>
          );
        }
        if (part.kind === "number") {
          return (
            <span key={index} className="metric text-cream" title={part.raw}>
              {part.label}
            </span>
          );
        }
        return <span key={index}>{part.value}</span>;
      })}
    </>
  );
}
