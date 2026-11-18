import { NextResponse } from "next/server";
import { processTelegramWebhook } from "@/application/telegram/process-telegram-webhook";
import { loadServerConfig } from "@/infrastructure/config/env";
import { buildWebhookPipelineDeps } from "@/infrastructure/security/defense-runtime";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024; // 64 KB cap for Telegram JSON updates

export async function POST(request: Request): Promise<NextResponse> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_WEBHOOK_BODY_BYTES) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }

  const config = loadServerConfig();
  const deps = buildWebhookPipelineDeps(config);

  const result = await processTelegramWebhook(
    {
      secretTokenHeader: request.headers.get("x-telegram-bot-api-secret-token"),
      rawBody,
    },
    deps,
  );

  return NextResponse.json(result.body, { status: result.httpStatus });
}
