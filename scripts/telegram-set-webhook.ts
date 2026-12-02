import { loadDotEnv } from "../src/lib/env.js";
import { setTelegramWebhook } from "../src/lib/telegram/send.js";

/**
 * Registers the Vercel webhook. Requires TELEGRAM_BOT_TOKEN, VERCEL_URL,
 * and TELEGRAM_WEBHOOK_SECRET. VERCEL_URL may be a host or a full https URL.
 */
async function main(): Promise<void> {
  loadDotEnv();
  const token = required("TELEGRAM_BOT_TOKEN");
  const secret = required("TELEGRAM_WEBHOOK_SECRET");
  const webhookUrl = webhookFrom(required("VERCEL_URL"));
  await setTelegramWebhook(token, webhookUrl, secret);
  console.log(`Telegram webhook set to ${webhookUrl}`);
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export function webhookFrom(vercelUrl: string): string {
  const host = vercelUrl.replace(/\/$/, "");
  const base = host.startsWith("http://") || host.startsWith("https://") ? host : `https://${host}`;
  return `${base}/api/telegram`;
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message.split(process.env.TELEGRAM_BOT_TOKEN ?? "\n").join("[redacted]"));
  process.exitCode = 1;
});
