import {
  processTelegramWebhook,
  type ProcessWebhookResult,
  type WebhookPipelineDeps,
} from "@/application/telegram/process-telegram-webhook";

export interface TelegramUpdateEnvelope {
  readonly update_id: number;
  readonly [key: string]: unknown;
}

export interface PollingRunnerOptions {
  readonly botToken: string;
  readonly webhookSecret: string;
  readonly localOrigin?: string; // e.g. http://127.0.0.1:3000
  readonly preferInProcess?: boolean;
  readonly pollTimeoutSeconds?: number;
  readonly onLog?: (message: string) => void;
  readonly fetchImpl?: typeof fetch;
  readonly createInProcessDeps?: () => WebhookPipelineDeps;
  readonly signal?: AbortSignal;
}

export interface PollingStepResult {
  readonly nextOffset: number;
  readonly processedCount: number;
  readonly transport: "http" | "in-process" | "idle";
}

function getTelegramApiBase(botToken: string): string {
  return `https://api.telegram.org/bot${botToken}`;
}

function formatLogTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function describeTelegramUpdate(update: TelegramUpdateEnvelope): string {
  const msg = update["message"] as
    | {
        from?: { id?: number; username?: string; first_name?: string };
        text?: string;
        caption?: string;
        photo?: unknown[];
      }
    | undefined;

  if (msg) {
    const uid = msg.from?.id ?? "unknown";
    const handle = msg.from?.username
      ? `@${msg.from.username}`
      : msg.from?.first_name ?? "tanpa-nama";

    if (Array.isArray(msg.photo) && msg.photo.length > 0) {
      const cap = msg.caption
        ? ` caption="${msg.caption.replace(/\s+/g, " ").slice(0, 40)}"`
        : "";
      return `user=${uid} (${handle}) | photo${cap}`;
    }

    if (typeof msg.text === "string") {
      const cleaned = msg.text.replace(/\s+/g, " ").trim();
      const preview =
        cleaned.length > 50 ? `${cleaned.slice(0, 50)}…` : cleaned;
      return `user=${uid} (${handle}) | text="${preview}"`;
    }

    return `user=${uid} (${handle}) | message`;
  }

  const cb = update["callback_query"] as
    | {
        from?: { id?: number; username?: string; first_name?: string };
        data?: string;
      }
    | undefined;

  if (cb) {
    const uid = cb.from?.id ?? "unknown";
    const handle = cb.from?.username
      ? `@${cb.from.username}`
      : cb.from?.first_name ?? "tanpa-nama";
    const data = typeof cb.data === "string" ? cb.data.slice(0, 40) : "";
    return `user=${uid} (${handle}) | callback="${data}"`;
  }

  return "update lainnya";
}

export async function clearTelegramWebhook(
  botToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(
    `${getTelegramApiBase(botToken)}/deleteWebhook?drop_pending_updates=false`,
    { method: "POST" },
  );
  if (!res.ok) {
    throw new Error(`Telegram deleteWebhook gagal dengan HTTP ${res.status}`);
  }
  const body = (await res.json()) as { ok?: boolean };
  return Boolean(body.ok);
}

export async function dispatchTelegramUpdate(
  rawBody: string,
  options: Pick<
    PollingRunnerOptions,
    | "webhookSecret"
    | "localOrigin"
    | "fetchImpl"
    | "createInProcessDeps"
    | "preferInProcess"
  >,
): Promise<{
  readonly result: ProcessWebhookResult;
  readonly transport: "http" | "in-process";
}> {
  if (options.preferInProcess && options.createInProcessDeps) {
    const result = await processTelegramWebhook(
      {
        secretTokenHeader: options.webhookSecret,
        rawBody,
      },
      options.createInProcessDeps(),
    );
    return {
      transport: "in-process",
      result,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const localOrigin = (
    options.localOrigin ?? "http://127.0.0.1:3000"
  ).replace(/\/+$/, "");

  try {
    const res = await fetchImpl(`${localOrigin}/api/telegram/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": options.webhookSecret,
      },
      body: rawBody,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const status = res.status === 400 || res.status === 401 ? res.status : 200;

    return {
      transport: "http",
      result: {
        httpStatus: status,
        body: json,
        decision: status === 200 ? "PROCESSED_TEXT" : "INVALID_PAYLOAD",
      },
    };
  } catch (httpErr) {
    // Only fall back to in-process execution when the local HTTP server is offline
    if (options.createInProcessDeps) {
      const result = await processTelegramWebhook(
        {
          secretTokenHeader: options.webhookSecret,
          rawBody,
        },
        options.createInProcessDeps(),
      );
      return {
        transport: "in-process",
        result,
      };
    }
    throw httpErr;
  }
}

function extractErrorCauseCode(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (!cause || typeof cause !== "object") {
    return null;
  }
  const code = (cause as { code?: unknown }).code;
  if (typeof code === "string" && code.length > 0) {
    return code;
  }
  const message = (cause as { message?: unknown }).message;
  if (typeof message === "string" && message.length > 0) {
    return message;
  }
  return null;
}

function formatPollingError(error: unknown): string {
  const base = error instanceof Error ? error.message : String(error);
  const causeDetail = extractErrorCauseCode(error);
  if (causeDetail && !base.includes(causeDetail)) {
    return `${base} (${causeDetail})`;
  }
  return base;
}

function isTransientPollDisconnect(error: unknown): boolean {
  const full = formatPollingError(error).toLowerCase();
  return (
    full.includes("und_err_socket") ||
    full.includes("econnreset") ||
    full.includes("etimedout") ||
    full.includes("other side closed") ||
    full.includes("aborted") ||
    full.includes("socket hang up") ||
    full.includes("und_err_connect_timeout") ||
    full.includes("und_err_headers_timeout")
  );
}

export async function pollTelegramUpdatesOnce(
  offset: number,
  options: PollingRunnerOptions,
): Promise<PollingStepResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const pollTimeoutSeconds = options.pollTimeoutSeconds ?? 15;
  const controller = new AbortController();

  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const requestTimeout = setTimeout(
    () => controller.abort(),
    (pollTimeoutSeconds + 15) * 1000,
  );

  try {
    const url = `${getTelegramApiBase(options.botToken)}/getUpdates`;
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Connection: "close",
      },
      signal: controller.signal,
      body: JSON.stringify({
        offset,
        timeout: pollTimeoutSeconds,
        allowed_updates: ["message", "callback_query"],
      }),
    });

    if (!res.ok) {
      throw new Error(`Telegram getUpdates HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      ok: boolean;
      result?: TelegramUpdateEnvelope[];
      description?: string;
    };

    if (!payload.ok) {
      throw new Error(payload.description ?? "Telegram getUpdates error");
    }

    const updates = payload.result ?? [];
    if (updates.length === 0) {
      return { nextOffset: offset, processedCount: 0, transport: "idle" };
    }

    let highestId = offset - 1;
    let lastTransport: "http" | "in-process" = "http";

    for (const update of updates) {
      if (update.update_id > highestId) {
        highestId = update.update_id;
      }
      const rawBody = JSON.stringify(update);
      const summary = describeTelegramUpdate(update);
      const startedAt = Date.now();

      try {
        const dispatched = await dispatchTelegramUpdate(rawBody, options);
        lastTransport = dispatched.transport;
        const durationMs = Date.now() - startedAt;
        const decision = dispatched.result.decision;
        const isProcessed =
          decision === "PROCESSED_TEXT" ||
          decision === "PROCESSED_PHOTO" ||
          decision === "PROCESSED_CALLBACK";
        const icon = isProcessed ? "✓" : "⚠";

        options.onLog?.(
          `[${formatLogTime()}] [bot] ${icon} #${update.update_id} | ${summary} → ${decision} (${durationMs}ms)`,
        );
      } catch (dispatchErr) {
        const durationMs = Date.now() - startedAt;
        const errMsg =
          dispatchErr instanceof Error
            ? dispatchErr.message
            : String(dispatchErr);
        options.onLog?.(
          `[${formatLogTime()}] [bot] ✗ #${update.update_id} | ${summary} → ERROR: ${errMsg} (${durationMs}ms)`,
        );
      }
    }

    return {
      nextOffset: highestId + 1,
      processedCount: updates.length,
      transport: lastTransport,
    };
  } finally {
    clearTimeout(requestTimeout);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export async function runTelegramPollingLoop(
  options: PollingRunnerOptions,
): Promise<void> {
  const log = options.onLog ?? ((msg: string) => console.info(msg));
  const fetchImpl = options.fetchImpl ?? fetch;
  const loopOptions: PollingRunnerOptions = {
    ...options,
    onLog: log,
  };

  await clearTelegramWebhook(options.botToken, fetchImpl);
  log(
    `[${formatLogTime()}] [bot] ✓ Webhook lama dilepas. Menunggu pesan masuk dari Telegram...`,
  );

  let offset = 0;
  let backoffMs = 1000;
  let consecutiveErrors = 0;
  let hadLoggedError = false;

  while (!options.signal?.aborted) {
    try {
      const step = await pollTelegramUpdatesOnce(offset, loopOptions);
      offset = step.nextOffset;
      if (hadLoggedError) {
        log(`[${formatLogTime()}] [bot] ✓ Koneksi polling Telegram pulih.`);
        hadLoggedError = false;
      }
      consecutiveErrors = 0;
      backoffMs = 1000;
    } catch (error) {
      if (options.signal?.aborted) {
        break;
      }
      consecutiveErrors += 1;
      const msg = formatPollingError(error);

      // Single transient socket drop during idle long-poll: reconnect quietly
      if (consecutiveErrors === 1 && isTransientPollDisconnect(error)) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }

      hadLoggedError = true;
      if (msg.includes("HTTP 409")) {
        log(
          `[${formatLogTime()}] [bot] ⚠ Konflik HTTP 409: Ada instance bot lain yang aktif polling! Tutup terminal bot lain. Coba lagi dalam ${backoffMs}ms...`,
        );
      } else {
        log(
          `[${formatLogTime()}] [bot] ⚠ Gangguan polling (${msg}), coba lagi dalam ${backoffMs}ms...`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
      backoffMs = Math.min(backoffMs * 2, 15_000);
    }
  }

  log(`[${formatLogTime()}] [bot] Dihentikan dengan aman.`);
}
