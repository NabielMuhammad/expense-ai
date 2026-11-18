import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  toAuthUserProfile,
  type AuthUserProfile,
} from "@/application/auth/auth-service";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/infrastructure/auth/jwt-session";
import { loadServerConfig } from "@/infrastructure/config/env";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export async function getOptionalAuthenticatedUser(): Promise<AuthUserProfile | null> {
  const config = loadServerConfig();
  if (!config.authSessionSecret || !config.databaseUrl) {
    return null;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const claims = verifySessionToken(token, config.authSessionSecret);
  if (!claims) {
    return null;
  }

  const user = await getPrismaClient().user.findUnique({
    where: { id: claims.sub },
  });
  if (!user) {
    return null;
  }

  return toAuthUserProfile(user);
}

export async function requireAuthenticatedUser(): Promise<AuthUserProfile> {
  const user = await getOptionalAuthenticatedUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}
