/**
 * Reads a value out of a CoinGecko JSON body.
 * Paths look like `data[0].attributes.volume_usd.h24` or
 * `data.attributes.holders.distribution_percentage.top_10`.
 */

export function valueAtPath(body: unknown, path: string): unknown {
  const parts = path.match(/[A-Za-z0-9_]+|\[\d+\]/g);
  if (!parts || parts.length === 0) return undefined;

  let current: unknown = body;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (part.startsWith("[")) {
      const index = Number(part.slice(1, -1));
      if (!Array.isArray(current)) return undefined;
      current = current[index];
      continue;
    }
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** String form of a scalar at `path`, or null when the path is missing or not a scalar. */
export function readObserved(body: unknown, path: string): string | null {
  const value = valueAtPath(body, path);
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return null;
}

export function readNumber(body: unknown, path: string): number | null {
  const observed = readObserved(body, path);
  if (observed === null) return null;
  const value = Number(observed);
  return Number.isFinite(value) ? value : null;
}
