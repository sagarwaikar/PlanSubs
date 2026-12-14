import "server-only";

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export function isMysqlConfigured(): boolean {
  const raw = process.env.DATABASE_URL?.trim();
  return Boolean(raw && /^mysqls?:\/\//i.test(raw));
}

export function getPrismaClient(): PrismaClient | null {
  if (!isMysqlConfigured()) return null;
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}

export function requirePrismaClient(): PrismaClient {
  const client = getPrismaClient();
  if (!client) {
    throw new Error("MySQL DATABASE_URL is not configured.");
  }
  return client;
}
