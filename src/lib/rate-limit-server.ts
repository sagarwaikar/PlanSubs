import "server-only";

import { getPrismaClient, isMysqlConfigured } from "@/lib/db";

const MAX_MEMORY_BUCKETS = 10_000;
const memoryBuckets = new Map<string, { count: number; resetAt: number }>();

export function consumeInMemoryRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): boolean {
  const now = Date.now();
  if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
    for (const [k, v] of memoryBuckets.entries()) {
      if (v.resetAt <= now) memoryBuckets.delete(k);
    }
    if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      const oldestKey = memoryBuckets.keys().next().value;
      if (oldestKey) memoryBuckets.delete(oldestKey);
    }
  }
  const current = memoryBuckets.get(key);
  if (!current || current.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  current.count += 1;
  return current.count <= maxAttempts;
}

export async function consumeMysqlRateLimit(params: {
  scope: string;
  rateKey: string;
  maxAttempts: number;
  windowMinutes: number;
  failClosed?: boolean;
}): Promise<boolean> {
  if (!isMysqlConfigured()) {
    return consumeInMemoryRateLimit(
      `${params.scope}:${params.rateKey}`,
      params.maxAttempts,
      params.windowMinutes * 60_000
    );
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return params.failClosed ? false : true;
  }

  const windowMs = Math.max(1, params.windowMinutes) * 60_000;
  const cutoff = new Date(Date.now() - windowMs);

  try {
    return await prisma.$transaction(async (tx) => {
      // Prune expired buckets for this key so table stays compact
      await tx.rateLimit.deleteMany({
        where: {
          scope: params.scope,
          rateKey: params.rateKey,
          createdAt: { lt: cutoff },
        },
      });

      const recentCount = await tx.rateLimit.count({
        where: {
          scope: params.scope,
          rateKey: params.rateKey,
          createdAt: { gte: cutoff },
        },
      });

      if (recentCount >= params.maxAttempts) {
        return false;
      }

      await tx.rateLimit.create({
        data: {
          scope: params.scope,
          rateKey: params.rateKey,
        },
      });

      return true;
    });
  } catch (err) {
    console.error("MySQL rate limit error:", err);
    return params.failClosed ? false : consumeInMemoryRateLimit(`${params.scope}:${params.rateKey}`, params.maxAttempts, windowMs);
  }
}
