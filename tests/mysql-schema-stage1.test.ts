import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

describe("Stage 1 – Prisma & MySQL Setup Guards", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
  });

  it("identifies valid MySQL connection URLs and fails closed when DATABASE_URL is absent", async () => {
    delete process.env.DATABASE_URL;
    const db = await import("@/lib/db");
    expect(db.isMysqlConfigured()).toBe(false);
    expect(db.getPrismaClient()).toBeNull();
    expect(() => db.requirePrismaClient()).toThrow("MySQL DATABASE_URL is not configured.");

    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/memsubs";
    expect(db.isMysqlConfigured()).toBe(false);

    process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1:3306/memsubs";
    expect(db.isMysqlConfigured()).toBe(true);
    const client = db.getPrismaClient();
    expect(client).not.toBeNull();
    await client?.$disconnect().catch(() => undefined);
  });
});
