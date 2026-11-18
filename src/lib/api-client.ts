export interface ApiFetchResult<T> {
  readonly ok: boolean;
  readonly status: number;
  readonly data: T | null;
  readonly error: string | null;
  readonly errorBody: Record<string, unknown> | null;
  readonly retryAfterSeconds: number | null;
  readonly offlineCached: boolean;
}

export async function apiJson<T>(
  input: string,
  init?: RequestInit,
): Promise<ApiFetchResult<T>> {
  try {
    const res = await fetch(input, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      credentials: "same-origin",
    });

    const offlineCached = res.headers.get("X-Expense-AI-Offline") === "1";
    const retryAfterHeader = res.headers.get("Retry-After");
    const parsedRetryHeader = retryAfterHeader
      ? Number.parseInt(retryAfterHeader, 10)
      : Number.NaN;

    const rawBody = (await res.json().catch(() => null)) as
      | (T & Record<string, unknown>)
      | null;

    const retryFromBody =
      rawBody && typeof rawBody.retryAfterSeconds === "number"
        ? rawBody.retryAfterSeconds
        : null;
    const retryAfterSeconds =
      retryFromBody !== null
        ? retryFromBody
        : Number.isFinite(parsedRetryHeader) && parsedRetryHeader > 0
          ? parsedRetryHeader
          : null;

    if (res.status === 401 && typeof window !== "undefined") {
      return {
        ok: false,
        status: 401,
        data: null,
        error:
          typeof rawBody?.error === "string"
            ? rawBody.error
            : "Sesi berakhir. Silakan masuk kembali.",
        errorBody: rawBody,
        retryAfterSeconds,
        offlineCached,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error:
          typeof rawBody?.error === "string"
            ? rawBody.error
            : `Terjadi kesalahan (HTTP ${res.status}).`,
        errorBody: rawBody,
        retryAfterSeconds,
        offlineCached,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: rawBody,
      error: null,
      errorBody: null,
      retryAfterSeconds: null,
      offlineCached,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: "Tidak dapat terhubung ke server. Periksa koneksi internet kamu.",
      errorBody: null,
      retryAfterSeconds: null,
      offlineCached: false,
    };
  }
}
