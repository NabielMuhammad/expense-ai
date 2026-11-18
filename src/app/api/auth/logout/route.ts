import { handleLogoutResponse } from "@/application/auth/auth-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const isHttps =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  return handleLogoutResponse(isHttps);
}
