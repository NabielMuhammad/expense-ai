import type { PrismaClient } from "@/generated/prisma/client";
import type { AiLogStatus, AiTaskType } from "@/generated/prisma/enums";

export interface CreateAiLogInput {
  readonly userId: string | null;
  readonly taskType: AiTaskType;
  readonly status: AiLogStatus;
  readonly latencyMs: number;
  readonly tokenUsage?: number | null;
  readonly errorCode?: string | null;
}

/**
 * Logs every Gemini API call for monitoring, debugging, and cost tracking.
 */
export async function createAiLog(
  prisma: PrismaClient,
  input: CreateAiLogInput,
): Promise<void> {
  await prisma.aiLog.create({
    data: {
      userId: input.userId,
      taskType: input.taskType,
      status: input.status,
      latencyMs: input.latencyMs,
      tokenUsage: input.tokenUsage ?? null,
      errorCode: input.errorCode ?? null,
    },
  });
}
