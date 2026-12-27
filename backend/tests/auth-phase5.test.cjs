const crypto = require("crypto");
const assert = require("assert");
const {
  hashPassword,
  verifyPasswordWithUpgrade,
} = require("../dist/backend/src/utils/password-hash.js");
const { createApp } = require("../dist/backend/src/app.js");

(async () => {
  // 1. Argon2id hash & verify
  const argonHash = await hashPassword("StrongPass!2026");
  assert(argonHash.startsWith("$argon2id$"), "Expected argon2id hash");
  const okArgon = await verifyPasswordWithUpgrade("StrongPass!2026", argonHash);
  assert.strictEqual(okArgon.valid, true);
  assert.strictEqual(okArgon.needsRehash, false);
  const badArgon = await verifyPasswordWithUpgrade("WrongPass", argonHash);
  assert.strictEqual(badArgon.valid, false);

  // 2. Legacy scrypt backwards-compatibility + transparent upgrade signal
  const salt = "0123456789abcdef0123456789abcdef";
  const key = crypto
    .scryptSync("LegacyPass!2026", salt, 64, { N: 16384, r: 8, p: 1 })
    .toString("hex");
  const legacyHash = `scrypt$16384$8$1$${salt}$${key}`;
  const okLegacy = await verifyPasswordWithUpgrade("LegacyPass!2026", legacyHash);
  assert.strictEqual(okLegacy.valid, true);
  assert.strictEqual(okLegacy.needsRehash, true);

  // 3. Live Express HTTP auth lifecycle tests
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    let r = await fetch(`${base}/api/auth/me`);
    assert.strictEqual(r.status, 401, "Unauthenticated /me must return 401");

    // Business admin blocked on /admin/login portal
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "fitness", password: "fitness123", portal: "admin" }),
    });
    assert.strictEqual(r.status, 403, "Business admin must be blocked on admin portal");

    // Super admin blocked on /login business portal
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "admin", password: "admin123", portal: "business" }),
    });
    assert.strictEqual(r.status, 403, "Super admin must be directed to /admin/login");

    // Invalid password -> 401
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "admin", password: "wrong", portal: "admin" }),
    });
    assert.strictEqual(r.status, 401, "Invalid password must return 401");

    // Super admin login -> 200 + HttpOnly cookie -> /me -> 200
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "admin", password: "admin123", portal: "admin" }),
    });
    assert.strictEqual(r.status, 200);
    const setCookie = r.headers.get("set-cookie") || "";
    assert(setCookie.includes("memsubs_session="), "Missing session cookie");
    assert(setCookie.toLowerCase().includes("httponly"), "Session cookie must be HttpOnly");
    const cookieHeader = setCookie.split(";")[0];
    const loginBody = await r.json();
    assert.strictEqual(loginBody.redirectTo, "/super-admin");

    r = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookieHeader } });
    assert.strictEqual(r.status, 200);
    const me = await r.json();
    assert.strictEqual(me.user.role, "super_admin");

    // Logout -> revokes session -> /me returns 401
    r = await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    assert.strictEqual(r.status, 200);
    r = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookieHeader } });
    assert.strictEqual(r.status, 401, "Revoked session must fail /me with 401");

    // Business admin login -> /business + server-derived businessId
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "fitness", password: "fitness123", portal: "business" }),
    });
    assert.strictEqual(r.status, 200);
    const bizBody = await r.json();
    assert.strictEqual(bizBody.redirectTo, "/business");
    assert.strictEqual(bizBody.user.businessId, "biz-1");

    // Suspended business -> /account-status
    r = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "titan", password: "suspended123", portal: "business" }),
    });
    assert.strictEqual(r.status, 200);
    const suspBody = await r.json();
    assert.strictEqual(suspBody.redirectTo, "/account-status");

    console.log("PHASE5_AUTH_TESTS_ALL_PASS (9/9 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
