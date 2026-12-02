/** Server-side Telegram sends. The bot token stays in the header path and is stripped from errors. */

export async function sendTelegramMessage(
  token: string,
  chatId: string,
  text: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!response.ok) {
    const raw = await response.text();
    throw new Error(`Telegram send failed (${response.status}). ${raw.replaceAll(token, "[redacted]").slice(0, 200)}`);
  }
}

export async function setTelegramWebhook(
  token: string,
  webhookUrl: string,
  secret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: webhookUrl, secret_token: secret, allowed_updates: ["message"] }),
  });
  const raw = await response.text();
  if (!response.ok || !raw.includes('"ok":true')) {
    throw new Error(`Telegram setWebhook failed (${response.status}). ${raw.replaceAll(token, "[redacted]").slice(0, 240)}`);
  }
}
