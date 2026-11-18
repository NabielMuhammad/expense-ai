"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Lock, LogIn } from "lucide-react";
import { apiJson } from "@/lib/api-client";

function formatCountdownMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    if (lockSeconds <= 0) return;

    const timer = setInterval(() => {
      setLockSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [lockSeconds]);

  const isLocked = lockSeconds > 0;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLocked) return;

    setErrorMsg(null);
    setSubmitting(true);

    const res = await apiJson<{
      ok?: boolean;
      retryAfterSeconds?: number;
      error?: string;
    }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: email.trim(),
        password,
      }),
    });

    setSubmitting(false);

    if (res.status === 429) {
      const retrySecs =
        res.retryAfterSeconds && res.retryAfterSeconds > 0
          ? res.retryAfterSeconds
          : 15 * 60;
      setLockSeconds(retrySecs);
      setErrorMsg(null);
      return;
    }

    if (!res.ok) {
      setErrorMsg(res.error ?? "Email atau kata sandi salah.");
      return;
    }

    router.push("/");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isLocked && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-danger-tint)",
            borderColor: "var(--status-danger)",
            color: "var(--status-danger-text)",
          }}
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Terlalu banyak percobaan. Coba lagi dalam{" "}
            <strong className="tabular-money">
              {formatCountdownMmSs(lockSeconds)}
            </strong>
          </span>
        </div>
      )}

      {errorMsg && !isLocked && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-danger-tint)",
            borderColor: "var(--status-danger)",
            color: "var(--status-danger-text)",
          }}
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMsg}</span>
        </div>
      )}

      <div>
        <label
          htmlFor="login-email"
          className="mb-1.5 block text-sm font-semibold"
        >
          Email
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="username"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="next"
          required
          disabled={isLocked || submitting}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="owner@expense.local"
          className="ea-input w-full px-3.5 text-base sm:text-sm disabled:opacity-60"
        />
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="login-password" className="text-sm font-semibold">
            Kata sandi
          </label>
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword}
            aria-controls="login-password"
            disabled={isLocked}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium"
            style={{ color: "var(--brand-text)" }}
          >
            {showPassword ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sembunyikan</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tampilkan</span>
              </>
            )}
          </button>
        </div>
        <input
          id="login-password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          enterKeyHint="done"
          required
          disabled={isLocked || submitting}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          className="ea-input w-full px-3.5 text-base sm:text-sm disabled:opacity-60"
        />
      </div>

      <button
        type="submit"
        disabled={isLocked || submitting}
        className="ea-btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 px-4 text-sm disabled:opacity-60"
      >
        <LogIn className="h-4 w-4" aria-hidden="true" />
        <span>
          {submitting
            ? "Memverifikasi..."
            : isLocked
              ? `Terkunci (${formatCountdownMmSs(lockSeconds)})`
              : "Masuk"}
        </span>
      </button>
    </form>
  );
}
