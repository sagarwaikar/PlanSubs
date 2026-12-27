import crypto from "crypto";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";

interface MemoryEntry {
  timestamps: number[];
}

const memoryBuckets = new Map<string, MemoryEntry>();

function hashRateKey(scope: string, rawKey: string): string {
  const salt = env.MEMSUBS_RATE_LIMIT_SALT || "memsubs-dev-rate-limit-salt";
  return crypto
    .createHash("sha256")
    .update(`${salt}:${scope}:${rawKey}`)
    .digest("hex")
    .slice(0, 64);
}

export async function consumeRateLimit(params: {
  scope: string;
  key: string;
  maxAttempts: number;
  windowMs: number;
}): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const { scope, key, maxAttempts, windowMs } = params;
  const now = Date.now();
  const windowStart = new Date(now - windowMs);
  const hashedKey = hashRateKey(scope, key);

  if (env.hasDatabaseUrl) {
    try {
      const prisma = getPrismaClient();
      const count = await prisma.rateLimit.count({
        where: {
          scope,
          rateKey: hashedKey,
          createdAt: { gte: windowStart },
        },
      });
      if (count >= maxAttempts) {
        return { allowed: false, retryAfterSec: Math.ceil(windowMs / 1000) };
      }
      await prisma.rateLimit.create({
        data: { scope, rateKey: hashedKey },
      });
      return { allowed: true, retryAfterSec: 0 };
    } catch {
      // Fall back to in-memory window if DB is temporarily unreachable
    }
  }

  const bucketKey = `${scope}:${hashedKey}`;
  const existing = memoryBuckets.get(bucketKey)?.timestamps || [];
  const active = existing.filter((ts) => ts >= now - windowMs);
  if (active.length >= maxAttempts) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    memoryBuckets.set(bucketKey, { timestamps: active });
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  memoryBuckets.set(bucketKey, { timestamps: active });
  return { allowed: true, retryAfterSec: 0 };
}
