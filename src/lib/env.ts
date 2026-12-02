import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Load a .env file into the process environment.
 * Existing variables win, so a shell export or a GitHub Actions secret
 * is never replaced by a blank line in the file.
 */
export function loadDotEnv(
  path = resolve(process.cwd(), ".env"),
  env: Record<string, string | undefined> = process.env,
): void {
  if (!existsSync(path)) return;

  const text = readFileSync(path, "utf8");
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eq = line.indexOf("=");
    if (eq <= 0) continue;

    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (env[key] !== undefined) continue;

    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
}
