import { PrismaClient } from "@prisma/client";
import { env } from "./env";

const globalForPrisma = globalThis as unknown as {
  __memsubsExpressPrisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.__memsubsExpressPrisma) {
    globalForPrisma.__memsubsExpressPrisma = new PrismaClient({
      log: env.isProduction ? ["error"] : ["warn", "error"],
    });
  }
  return globalForPrisma.__memsubsExpressPrisma;
}
