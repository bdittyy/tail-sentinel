import { loadBoard } from "../../../lib/dashboard/load";
import { sendTelegramMessage } from "../../../lib/telegram/send";
import { findCalls, formatAbout, formatCallLookup, formatLatest, formatTrack, parseCommand, summarizeGrades } from "../../../lib/telegram/format";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!secret) return new Response("TELEGRAM_WEBHOOK_SECRET is not set", { status: 503 });
  const header = request.headers.get("x-telegram-bot-api-secret-token");
  if (header !== secret) return new Response("unauthorized", { status: 401 });

  const update = (await request.json()) as {
    message?: { text?: string; chat?: { id?: number | string } };
  };
  const text = update.message?.text;
  const chatId = update.message?.chat?.id;
  if (!text || chatId == null) return Response.json({ ok: true });

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return new Response("TELEGRAM_BOT_TOKEN is not set", { status: 503 });

  const reply = await replyTo(text);
  await sendTelegramMessage(token, String(chatId), reply);
  return Response.json({ ok: true });
}

async function replyTo(text: string): Promise<string> {
  const command = parseCommand(text);
  if (!command) return "Send /latest, /call <symbol or address>, /track, or /about.";
  if (command.name === "about") return formatAbout();
  const board = await loadBoard();
  if (command.name === "latest") return formatLatest(board.calls);
  if (command.name === "call") return formatCallLookup(findCalls(board.calls, command.arg));
  if (command.name === "track") {
    const verdicts = new Map(board.calls.map((call) => [call.id, call.verdict]));
    return formatTrack(summarizeGrades(board.grades, verdicts));
  }
  return "Unknown command. Send /latest, /call <symbol or address>, /track, or /about.";
}
