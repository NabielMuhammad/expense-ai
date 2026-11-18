import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { getOptionalAuthenticatedUser } from "@/infrastructure/auth/current-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk",
};

export default async function LoginPage() {
  const existingUser = await getOptionalAuthenticatedUser();
  if (existingUser) {
    redirect("/");
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="ea-card p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3.5">
          <div
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
            style={{
              backgroundColor: "var(--brand)",
              color: "var(--brand-on-fill)",
            }}
          >
            Rp
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Expense AI</h1>
            <p
              className="text-sm"
              style={{ color: "var(--text-secondary)" }}
            >
              Masuk ke dashboard pengeluaran pribadi
            </p>
          </div>
        </div>

        <LoginForm />

        <p
          className="mt-6 border-t pt-4 text-center text-xs"
          style={{
            borderColor: "var(--border)",
            color: "var(--text-secondary)",
          }}
        >
          Akses privat satu pengguna. Pencatatan harian terhubung ke bot
          Telegram.
        </p>
      </div>
    </main>
  );
}
