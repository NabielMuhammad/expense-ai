import type { PrismaClient, User } from "@/generated/prisma/client";

/**
 * Ensures a user record exists for a Telegram user ID.
 * Creates a new user if none found, using the Telegram username as display name.
 * Called at the application layer boundary before any DB operation.
 */
export async function ensureUserByTelegramId(
  prisma: PrismaClient,
  telegramUserId: number,
  telegramUsername: string | null,
): Promise<User> {
  const existing = await prisma.user.findUnique({
    where: { telegramUserId: BigInt(telegramUserId) },
  });

  if (existing) {
    // Update username if changed
    if (
      telegramUsername &&
      existing.telegramUsername !== telegramUsername
    ) {
      return prisma.user.update({
        where: { id: existing.id },
        data: { telegramUsername },
      });
    }
    return existing;
  }

  return prisma.user.create({
    data: {
      telegramUserId: BigInt(telegramUserId),
      telegramUsername: telegramUsername ?? undefined,
      name: telegramUsername ?? `User ${telegramUserId}`,
    },
  });
}
