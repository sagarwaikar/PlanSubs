import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

type MockCookieEntry = { name: string; value: string };
const mockCookieMap = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string): MockCookieEntry | undefined => {
      const value = mockCookieMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll: (): MockCookieEntry[] =>
      Array.from(mockCookieMap.entries()).map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      if (!value) {
        mockCookieMap.delete(name);
      } else {
        mockCookieMap.set(name, value);
      }
    },
  })),
}));

interface MockUserRow {
  id: string;
  username: string;
  email: string;
  fullName: string | null;
  role: "super_admin" | "business_admin";
  businessId: string | null;
  passwordHash: string;
  lastLoginAt?: Date | null;
  business?: Record<string, unknown> | null;
}

interface MockSessionRow {
  id: string;
  userId: string;
  tokenHash: string;
  rememberMe: boolean;
  expiresAt: Date;
  revokedAt: Date | null;
}

interface MockResetRow {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

function createInMemoryPrismaMock() {
  const users = new Map<string, MockUserRow>();
  const sessions = new Map<string, MockSessionRow>();
  const resetTokens = new Map<string, MockResetRow>();
  const rateLimits: Array<{ scope: string; rateKey: string; createdAt: Date }> = [];
  let sessionTimeoutDays = 14;

  const client = {
    platformSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        if (where.key === "general_settings") {
          return {
            key: "general_settings",
            value: {
              session_timeout_days: sessionTimeoutDays,
              super_admin_email: "owner-sa@memsubs.plansubs.com",
            },
          };
        }
        return null;
      }),
    },
    member: {
      count: vi.fn(async () => 4),
    },
    saasPlan: {
      findMany: vi.fn(async () => [{ id: "plan-1", name: "Growth", maxMembers: 200 }]),
    },
    saasSubscription: {
      findFirst: vi.fn(async () => ({ saasPlanId: "plan-1" })),
    },
    rateLimit: {
      deleteMany: vi.fn(
        async ({
          where,
        }: {
          where: { scope: string; rateKey: string; createdAt: { lt: Date } };
        }) => {
          for (let i = rateLimits.length - 1; i >= 0; i -= 1) {
            const row = rateLimits[i];
            if (
              row.scope === where.scope &&
              row.rateKey === where.rateKey &&
              row.createdAt < where.createdAt.lt
            ) {
              rateLimits.splice(i, 1);
            }
          }
          return { count: 0 };
        }
      ),
      count: vi.fn(
        async ({
          where,
        }: {
          where: { scope: string; rateKey: string; createdAt: { gte: Date } };
        }) =>
          rateLimits.filter(
            (row) =>
              row.scope === where.scope &&
              row.rateKey === where.rateKey &&
              row.createdAt >= where.createdAt.gte
          ).length
      ),
      create: vi.fn(async ({ data }: { data: { scope: string; rateKey: string } }) => {
        rateLimits.push({
          scope: data.scope,
          rateKey: data.rateKey,
          createdAt: new Date(),
        });
        return data;
      }),
    },
    user: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { email?: string; role?: string; businessId?: string; username?: string | { in: string[] } };
        }) => {
          for (const user of users.values()) {
            if (where.role && user.role !== where.role) continue;
            if (where.businessId && user.businessId !== where.businessId) continue;
            if (where.email) {
              if (user.email.toLowerCase() === where.email.toLowerCase()) return { ...user };
              continue;
            }
            if (typeof where.username === "string") {
              if (user.username.toLowerCase() === where.username.toLowerCase()) return { ...user };
              continue;
            }
            if (where.username && typeof where.username === "object") {
              if (where.username.in.some((v) => v.toLowerCase() === user.username.toLowerCase())) {
                return { ...user };
              }
              continue;
            }
            if (where.role || where.businessId) {
              return { ...user };
            }
          }
          return null;
        }
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const user = users.get(where.id);
        return user ? { ...user } : null;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<MockUserRow>;
        }) => {
          const user = users.get(where.id);
          if (!user) throw new Error("User not found");
          Object.assign(user, data);
          return { ...user };
        }
      ),
    },
    session: {
      create: vi.fn(async ({ data }: { data: Omit<MockSessionRow, "revokedAt"> }) => {
        const row: MockSessionRow = { ...data, revokedAt: null };
        sessions.set(row.tokenHash, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const row = sessions.get(where.tokenHash);
        if (!row) return null;
        const user = users.get(row.userId) ?? null;
        return { ...row, user: user ? { ...user } : null };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            userId?: string;
            businessId?: string;
            tokenHash?: string | { not: string };
            revokedAt?: null;
            user?: { businessId: string; role: string };
          };
          data: { revokedAt: Date };
        }) => {
          let count = 0;
          for (const row of sessions.values()) {
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (where.userId && row.userId !== where.userId) continue;
            if (typeof where.tokenHash === "string" && row.tokenHash !== where.tokenHash) continue;
            if (
              where.tokenHash &&
              typeof where.tokenHash === "object" &&
              row.tokenHash === where.tokenHash.not
            ) {
              continue;
            }
            if (where.user) {
              const owner = users.get(row.userId);
              if (!owner || owner.businessId !== where.user.businessId || owner.role !== where.user.role) {
                continue;
              }
            }
            row.revokedAt = data.revokedAt;
            count += 1;
          }
          return { count };
        }
      ),
    },
    passwordResetToken: {
      create: vi.fn(async ({ data }: { data: Omit<MockResetRow, "usedAt"> }) => {
        const row: MockResetRow = { ...data, usedAt: null };
        resetTokens.set(row.tokenHash, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const row = resetTokens.get(where.tokenHash);
        return row ? { ...row } : null;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: { usedAt: Date } }) => {
          for (const row of resetTokens.values()) {
            if (row.id === where.id) {
              row.usedAt = data.usedAt;
              return { ...row };
            }
          }
          throw new Error("Reset token not found");
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            id?: string;
            userId?: string;
            usedAt?: null;
            expiresAt?: { gt: Date };
          };
          data: { usedAt: Date };
        }) => {
          let count = 0;
          for (const row of resetTokens.values()) {
            if (where.id && row.id !== where.id) continue;
            if (where.userId && row.userId !== where.userId) continue;
            if (where.usedAt === null && row.usedAt !== null) continue;
            if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) continue;
            row.usedAt = data.usedAt;
            count += 1;
          }
          return { count };
        }
      ),
    },
    activityLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
    },
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") {
        return (arg as (tx: unknown) => Promise<unknown>)(client);
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return arg;
    }),
  };

  return {
    client,
    users,
    sessions,
    resetTokens,
    rateLimits,
    setTimeoutDays: (days: number) => {
      sessionTimeoutDays = days;
    },
  };
}

let activePrismaMock: ReturnType<typeof createInMemoryPrismaMock>;

const mockSendPasswordResetEmail = vi.fn(async () => ({ sent: true }));
const mockIsSmtpConfigured = vi.fn(() => false);

vi.mock("@/lib/email-server", () => ({
  isSmtpConfigured: () => mockIsSmtpConfigured(),
  sendPasswordResetEmail: (...args: unknown[]) =>
    (mockSendPasswordResetEmail as (...a: unknown[]) => Promise<{ sent: boolean }>)(...args),
}));

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: vi.fn(() => Boolean(process.env.DATABASE_URL?.startsWith("mysql://"))),
  getPrismaClient: vi.fn(() =>
    process.env.DATABASE_URL?.startsWith("mysql://") ? activePrismaMock.client : null
  ),
  requirePrismaClient: vi.fn(() => activePrismaMock.client),
}));

describe("Stage 2 – Application-Managed MySQL Auth & Sessions", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    activePrismaMock = createInMemoryPrismaMock();
    process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1:3306/memsubs_test";
  });

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
  });

  it("hashes passwords with scrypt and verifies matching/non-matching passwords cleanly", async () => {
    const { hashPassword, verifyPassword, sha256Hex } = await import("@/lib/password-hash");

    const hashA = await hashPassword("MemSubs#Pass123");
    const hashB = await hashPassword("MemSubs#Pass123");

    expect(hashA.startsWith("scrypt$")).toBe(true);
    expect(hashA.split("$")).toHaveLength(3);
    expect(hashA).not.toBe(hashB);
    expect(await verifyPassword("MemSubs#Pass123", hashA)).toBe(true);
    expect(await verifyPassword("WrongPassword", hashA)).toBe(false);
    expect(await verifyPassword("MemSubs#Pass123", "invalid-hash-format")).toBe(false);
    expect(sha256Hex("token")).toHaveLength(64);
  });

  it("authenticates users by username or email, enforces archived lockout, and creates hashed session records", async () => {
    const { hashPassword, sha256Hex } = await import("@/lib/password-hash");
    const { authenticateWithMysql, getMysqlAuthContext } = await import("@/lib/mysql-auth-server");

    const passwordHash = await hashPassword("GymSecret#2026");
    activePrismaMock.users.set("user-biz", {
      id: "user-biz",
      username: "ironfit",
      email: "ironfit@demo.memsubs.plansubs.com",
      fullName: "Iron Fit Owner",
      role: "business_admin",
      businessId: "biz-1",
      passwordHash,
      business: {
        id: "biz-1",
        name: "Iron Fit Gym",
        category: "gym",
        phone: "9876543210",
        email: "owner@ironfit.in",
        address: "Pune",
        businessDescription: null,
        logoUrl: null,
        instagramUrl: null,
        facebookUrl: null,
        googleBusinessUrl: null,
        whatsappNumber: "9876543210",
        upiId: null,
        upiQrUrl: null,
        accountStatus: "active",
        accountLifecycleStatus: "active",
        archivedAt: null,
        archiveReason: null,
        timezone: "Asia/Kolkata",
        subscriptionPlan: "Growth",
        subscriptionStatus: "active",
        subscriptionStartDate: new Date("2026-01-01"),
        subscriptionEndDate: new Date("2099-01-01"),
        gracePeriodDays: 3,
        pauseSettings: null,
        attendanceQrEnabled: true,
        qrCheckinToken: "qr-1",
        qrTokenUpdatedAt: null,
        locationLatitude: null,
        locationLongitude: null,
        locationAddress: null,
        locationAccuracyMetres: null,
        locationUpdatedAt: null,
        leadsManagementEnabled: true,
        memberLimitOverride: null,
        createdAt: new Date("2026-01-01"),
      },
    });

    const badPass = await authenticateWithMysql({
      identifier: "ironfit",
      password: "wrong",
      rememberMe: false,
    });
    expect(badPass.ok).toBe(false);
    if (!badPass.ok) expect(badPass.statusCode).toBe(401);

    const authOk = await authenticateWithMysql({
      identifier: "IronFit",
      password: "GymSecret#2026",
      rememberMe: true,
    });
    expect(authOk.ok).toBe(true);
    if (!authOk.ok) return;

    expect(authOk.role).toBe("business_admin");
    expect(authOk.maxAgeSeconds).toBe(14 * 24 * 60 * 60);

    const storedSession = activePrismaMock.sessions.get(sha256Hex(authOk.token));
    expect(storedSession).toBeDefined();
    expect(storedSession?.tokenHash).not.toBe(authOk.token);

    const context = await getMysqlAuthContext({
      rawTokenOverride: authOk.token,
      includeCapacity: true,
    });
    expect(context?.role).toBe("business_admin");
    expect(context?.businessId).toBe("biz-1");
    expect(context?.business?.member_capacity?.member_count).toBe(4);
    expect(context?.business?.member_capacity?.member_limit).toBe(200);

    // Archived businesses cannot log in
    (activePrismaMock.users.get("user-biz")!.business as Record<string, unknown>).accountLifecycleStatus =
      "archived";
    const archivedResult = await authenticateWithMysql({
      identifier: "ironfit@demo.memsubs.plansubs.com",
      password: "GymSecret#2026",
      rememberMe: false,
    });
    expect(archivedResult.ok).toBe(false);
    if (!archivedResult.ok) expect(archivedResult.statusCode).toBe(403);
  });

  it("changes password with current-password check, revokes sibling sessions, and handles single-use reset tokens", async () => {
    const { hashPassword, verifyPassword, sha256Hex } = await import("@/lib/password-hash");
    const {
      authenticateWithMysql,
      changeMysqlPassword,
      createMysqlPasswordResetToken,
      completeMysqlPasswordReset,
      getMysqlAuthContext,
    } = await import("@/lib/mysql-auth-server");

    activePrismaMock.users.set("user-sa", {
      id: "user-sa",
      username: "superadmin",
      email: "admin@demo.memsubs.plansubs.com",
      fullName: "Platform Super Admin",
      role: "super_admin",
      businessId: null,
      passwordHash: await hashPassword("OldSuperPass#1"),
      business: null,
    });

    const s1 = await authenticateWithMysql({
      identifier: "superadmin",
      password: "OldSuperPass#1",
      rememberMe: false,
    });
    const s2 = await authenticateWithMysql({
      identifier: "admin@demo.memsubs.plansubs.com",
      password: "OldSuperPass#1",
      rememberMe: false,
    });
    expect(s1.ok && s2.ok).toBe(true);
    if (!s1.ok || !s2.ok) return;

    // Wrong current password rejected
    const wrongChange = await changeMysqlPassword({
      userId: "user-sa",
      currentPassword: "WrongCurrentPassword",
      newPassword: "NewSuperPass#2",
      currentRawToken: s1.token,
    });
    expect(wrongChange.ok).toBe(false);

    // Valid password change updates hash and revokes s2 while keeping s1 active
    const okChange = await changeMysqlPassword({
      userId: "user-sa",
      currentPassword: "OldSuperPass#1",
      newPassword: "NewSuperPass#2",
      currentRawToken: s1.token,
    });
    expect(okChange.ok).toBe(true);
    expect(await verifyPassword("NewSuperPass#2", activePrismaMock.users.get("user-sa")!.passwordHash)).toBe(true);
    expect(await getMysqlAuthContext({ rawTokenOverride: s1.token, includeCapacity: false })).not.toBeNull();
    expect(await getMysqlAuthContext({ rawTokenOverride: s2.token, includeCapacity: false })).toBeNull();

    // Password reset creates single-use hashed token and revokes s1 upon completion
    const resetReq = await createMysqlPasswordResetToken("superadmin");
    expect(resetReq.created).toBe(true);
    expect(resetReq.rawToken).toBeDefined();
    expect(activePrismaMock.resetTokens.get(sha256Hex(resetReq.rawToken!))).toBeDefined();

    const resetDone = await completeMysqlPasswordReset({
      rawToken: resetReq.rawToken!,
      newPassword: "ResetSuperPass#3",
    });
    expect(resetDone.ok).toBe(true);
    expect(await getMysqlAuthContext({ rawTokenOverride: s1.token, includeCapacity: false })).toBeNull();

    // Reusing same token fails
    const replay = await completeMysqlPasswordReset({
      rawToken: resetReq.rawToken!,
      newPassword: "AnotherPass#4",
    });
    expect(replay.ok).toBe(false);
  });

  it("enforces MySQL rate limit windows cleanly", async () => {
    const { consumeMysqlRateLimit } = await import("@/lib/rate-limit-server");

    for (let i = 0; i < 3; i += 1) {
      const ok = await consumeMysqlRateLimit({
        scope: "auth_login",
        rateKey: "key-1",
        maxAttempts: 3,
        windowMinutes: 15,
      });
      expect(ok).toBe(true);
    }

    const blocked = await consumeMysqlRateLimit({
      scope: "auth_login",
      rateKey: "key-1",
      maxAttempts: 3,
      windowMinutes: 15,
    });
    expect(blocked).toBe(false);
  });

  it("serves /api/auth/login, change-password, forgot-password, reset-password, and logout end-to-end against MySQL session cookies", async () => {
    const { hashPassword } = await import("@/lib/password-hash");
    const { APP_SESSION_COOKIE } = await import("@/lib/mysql-auth-server");

    activePrismaMock.users.set("user-api", {
      id: "user-api",
      username: "apisa",
      email: "apisa@demo.memsubs.plansubs.com",
      fullName: "API Admin",
      role: "super_admin",
      businessId: null,
      passwordHash: await hashPassword("RoutePass#123"),
      business: null,
    });

    const loginRoute = await import("@/app/api/auth/login/route");
    const changePwRoute = await import("@/app/api/auth/change-password/route");
    const forgotPwRoute = await import("@/app/api/auth/forgot-password/route");
    const resetPwRoute = await import("@/app/api/auth/reset-password/route");
    const logoutRoute = await import("@/app/api/auth/logout/route");

    const loginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        username: "apisa",
        password: "RoutePass#123",
        rememberMe: false,
      }),
    });

    const loginRes = await loginRoute.POST(loginReq);
    expect(loginRes.status).toBe(200);
    const sessionCookie = loginRes.cookies.get(APP_SESSION_COOKIE)?.value;
    expect(sessionCookie).toBeTruthy();

    // Put cookie into mocked server cookies() store for authenticated routes
    mockCookieMap.set(APP_SESSION_COOKIE, sessionCookie!);

    const changeRes = await changePwRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          currentPassword: "RoutePass#123",
          newPassword: "UpdatedRoutePass#456",
          confirmPassword: "UpdatedRoutePass#456",
        }),
      })
    );
    expect(changeRes.status).toBe(200);

    // Forgot password returns safe generic response without leaking token
    const forgotRes = await forgotPwRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ identifier: "apisa" }),
      })
    );
    expect(forgotRes.status).toBe(200);
    const forgotJson = (await forgotRes.json()) as Record<string, unknown>;
    expect(forgotJson.ok).toBe(true);
    expect(forgotJson.rawToken).toBeUndefined();

    // Reject missing token on reset-password
    const missingTokenRes = await resetPwRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          password: "ResetLongPassword#999",
          confirmPassword: "ResetLongPassword#999",
        }),
      })
    );
    expect(missingTokenRes.status).toBe(400);

    // Valid reset token works via /api/auth/reset-password and expires cookie
    const { createMysqlPasswordResetToken } = await import("@/lib/mysql-auth-server");
    const generated = await createMysqlPasswordResetToken("apisa");
    expect(generated.created).toBe(true);
    const validResetRes = await resetPwRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          token: generated.rawToken,
          password: "ResetLongPassword#999",
          confirmPassword: "ResetLongPassword#999",
        }),
      })
    );
    expect(validResetRes.status).toBe(200);
    expect(validResetRes.cookies.get(APP_SESSION_COOKIE)?.value).toBe("");

    // Logout on remaining/newly created session revokes the active MySQL session and clears cookie
    const reloginRes = await loginRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          username: "apisa",
          password: "ResetLongPassword#999",
          rememberMe: false,
        }),
      })
    );
    expect(reloginRes.status).toBe(200);
    const reloginToken = reloginRes.cookies.get(APP_SESSION_COOKIE)!.value;
    mockCookieMap.set(APP_SESSION_COOKIE, reloginToken);

    const logoutRes = await logoutRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${APP_SESSION_COOKIE}=${reloginToken}`,
        },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.cookies.get(APP_SESSION_COOKIE)?.value).toBe("");
    const anyActive = Array.from(activePrismaMock.sessions.values()).some(
      (s) => s.revokedAt === null
    );
    expect(anyActive).toBe(false);
  });

  it("allows Business Admin login with bare 10-digit mobile number and revokes sessions when Super Admin resets password", async () => {
    const { hashPassword } = await import("@/lib/password-hash");
    const { authenticateWithMysql, getMysqlAuthContext } = await import("@/lib/mysql-auth-server");
    const { mysqlResetAdminBusinessPassword } = await import("@/lib/mysql-admin-server");

    activePrismaMock.users.set("user-mobile", {
      id: "user-mobile",
      username: "W8600872507",
      email: "w8600872507@auth.memsubs.local",
      fullName: "Mobile Owner",
      role: "business_admin",
      businessId: "biz-mobile",
      passwordHash: await hashPassword("InitialBiz#123"),
      business: {
        id: "biz-mobile",
        name: "Mobile Gym",
        category: "gym",
        phone: "8600872507",
        email: "owner@mobilegym.in",
        address: "Pune",
        accountStatus: "active",
        accountLifecycleStatus: "active",
        timezone: "Asia/Kolkata",
        subscriptionPlan: "Growth",
        subscriptionStatus: "active",
        subscriptionStartDate: new Date("2026-01-01"),
        subscriptionEndDate: new Date("2099-01-01"),
        gracePeriodDays: 3,
        createdAt: new Date("2026-01-01"),
      },
    });

    // Login with bare 10-digit mobile number (no 'W' prefix)
    const loginRes = await authenticateWithMysql({
      identifier: "8600872507",
      password: "InitialBiz#123",
      rememberMe: false,
    });
    expect(loginRes.ok).toBe(true);
    if (!loginRes.ok) return;

    // Super Admin resets Business Admin password
    const resetRes = await mysqlResetAdminBusinessPassword({
      businessId: "biz-mobile",
      password: "ResetBySA#999",
      actorName: "Platform Super Admin",
    });
    expect(resetRes.ok).toBe(true);

    // Existing session is immediately invalidated
    expect(
      await getMysqlAuthContext({ rawTokenOverride: loginRes.token, includeCapacity: false })
    ).toBeNull();

    // Old password no longer works; new password works
    const oldPassLogin = await authenticateWithMysql({
      identifier: "8600872507",
      password: "InitialBiz#123",
      rememberMe: false,
    });
    expect(oldPassLogin.ok).toBe(false);

    const newPassLogin = await authenticateWithMysql({
      identifier: "8600872507",
      password: "ResetBySA#999",
      rememberMe: false,
    });
    expect(newPassLogin.ok).toBe(true);
  });

  it("sends Super Admin reset email via SMTP using configured super_admin_email and rejects expired reset tokens", async () => {
    const { hashPassword, sha256Hex } = await import("@/lib/password-hash");
    const { completeMysqlPasswordReset } = await import("@/lib/mysql-auth-server");
    const forgotPwRoute = await import("@/app/api/auth/forgot-password/route");

    mockIsSmtpConfigured.mockReturnValue(true);
    mockSendPasswordResetEmail.mockClear();

    activePrismaMock.users.set("user-sa-bootstrap", {
      id: "user-sa-bootstrap",
      username: "admin",
      email: "admin@auth.memsubs.local",
      fullName: "Platform Super Admin",
      role: "super_admin",
      businessId: null,
      passwordHash: await hashPassword("SuperSecret#2026"),
      business: null,
    });

    const res = await forgotPwRoute.POST(
      new NextRequest("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ identifier: "owner-sa@memsubs.plansubs.com" }),
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.rawToken).toBeUndefined();

    expect(mockSendPasswordResetEmail).toHaveBeenCalledTimes(1);
    const emailArg = (mockSendPasswordResetEmail.mock.calls[0] as unknown as [
      { to: string; resetUrl: string; expiresInMinutes: number },
    ])[0];
    expect(emailArg.to).toBe("owner-sa@memsubs.plansubs.com");
    expect(emailArg.resetUrl).toMatch(/\/reset-password\?token=/);
    expect(emailArg.expiresInMinutes).toBe(15);

    // Expire the generated token and verify reset is rejected
    const tokenParam = new URL(emailArg.resetUrl).searchParams.get("token")!;
    const storedToken = activePrismaMock.resetTokens.get(sha256Hex(tokenParam));
    expect(storedToken).toBeDefined();
    storedToken!.expiresAt = new Date(Date.now() - 60_000);

    const expiredRes = await completeMysqlPasswordReset({
      rawToken: tokenParam,
      newPassword: "NewLongPassword#2026",
    });
    expect(expiredRes.ok).toBe(false);
    mockIsSmtpConfigured.mockReturnValue(false);
  });
});
