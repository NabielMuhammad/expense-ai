import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SYSTEM_CATEGORIES } from "../src/domain/categories/system-categories";
import { hashPassword } from "../src/infrastructure/auth/password-hash";
import { parseAllowedTelegramUserIds } from "../src/infrastructure/config/env";

const connectionString = process.env["DATABASE_URL"];
if (!connectionString) {
  throw new Error("DATABASE_URL wajib diisi untuk menjalankan prisma/seed.ts");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main(): Promise<void> {
  for (const category of SYSTEM_CATEGORIES) {
    const existing = await prisma.category.findFirst({
      where: {
        userId: null,
        slug: category.slug,
      },
      select: { id: true },
    });

    if (!existing) {
      await prisma.category.create({
        data: {
          userId: null,
          name: category.name,
          slug: category.slug,
          icon: category.icon,
          colorToken: category.colorToken,
          isSystem: true,
          sortOrder: category.sortOrder,
        },
      });
    }
  }

  console.info(
    `Seeded ${SYSTEM_CATEGORIES.length} system categories successfully.`,
  );

  const adminEmail = process.env["DASHBOARD_ADMIN_EMAIL"]?.trim().toLowerCase();
  const adminPassword = process.env["DASHBOARD_ADMIN_PASSWORD"]?.trim();
  const adminName = process.env["DASHBOARD_ADMIN_NAME"]?.trim() || "Owner";
  const allowedIds = parseAllowedTelegramUserIds(
    process.env["ALLOWED_TELEGRAM_USER_IDS"],
  );
  const primaryTelegramId = allowedIds[0] ? BigInt(allowedIds[0]) : null;

  if (adminEmail && adminPassword && adminPassword.length >= 8) {
    const passwordHash = hashPassword(adminPassword);
    const byEmail = await prisma.user.findUnique({ where: { email: adminEmail } });
    const byTelegram =
      !byEmail && primaryTelegramId
        ? await prisma.user.findUnique({
            where: { telegramUserId: primaryTelegramId },
          })
        : null;

    const target = byEmail ?? byTelegram;
    if (target) {
      await prisma.user.update({
        where: { id: target.id },
        data: {
          email: adminEmail,
          passwordHash,
          name: adminName,
          ...(primaryTelegramId && !target.telegramUserId
            ? { telegramUserId: primaryTelegramId }
            : {}),
        },
      });
      console.info(`Updated dashboard owner account for ${adminEmail}.`);
    } else {
      await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash,
          name: adminName,
          telegramUserId: primaryTelegramId ?? undefined,
        },
      });
      console.info(`Created dashboard owner account for ${adminEmail}.`);
    }
  }
}

main()
  .catch((error: unknown) => {
    console.error("Failed to seed database:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
