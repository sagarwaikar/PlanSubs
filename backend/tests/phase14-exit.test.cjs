const assert = require("assert");
const { createApp } = require("../dist/backend/src/app.js");

async function login(base, identifier, password, portal) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password, portal }),
  });
  assert.strictEqual(r.status, 200);
  return (r.headers.get("set-cookie") || "").split(";")[0];
}

(async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const cookieA = await login(base, "fitness", "fitness123", "business");
    const cookieB = await login(base, "coaching", "coaching123", "business");
    const cookieAdmin = await login(base, "admin", "admin123", "admin");

    // 1. Tenant-isolated CSV export: Business A contains Aarav, NEVER Sneha Gupta (Business B)
    let r = await fetch(`${base}/api/business/export/members`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    assert((r.headers.get("content-type") || "").includes("text/csv"));
    const csvA = await r.text();
    assert(csvA.includes("Aarav Deshmukh"), "Business A export must include Business A members");
    assert(!csvA.includes("Sneha Gupta"), "Tenant leak check: Business A export must NEVER include Business B members");

    // 2. Full relational JSON export bundle
    r = await fetch(`${base}/api/business/export/full_bundle`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    const bundleA = await r.json();
    assert.strictEqual(bundleA.businessId, "biz-1");
    assert(bundleA.members.every((m) => m.businessId === "biz-1"));

    // 3. Business A submits Account Closure request -> does NOT delete data immediately
    r = await fetch(`${base}/api/business/closure-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ reason: "Relocating branch operations next quarter." }),
    });
    assert.strictEqual(r.status, 201);
    const cls = (await r.json()).request;
    assert.strictEqual(cls.status, "requested");

    // Verify Business A's members are still intact
    r = await fetch(`${base}/api/business/members`, { headers: { Cookie: cookieA } });
    assert((await r.json()).members.length >= 3, "Closure request must NOT immediately delete data");

    // 4. Business B cannot see Business A's closure request
    r = await fetch(`${base}/api/business/closure-request`, { headers: { Cookie: cookieB } });
    assert.strictEqual((await r.json()).requests.length, 0);

    // 5. Business A cannot approve its own closure request -> 403
    r = await fetch(`${base}/api/admin/closure-requests/${cls.id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ decision: "approve" }),
    });
    assert.strictEqual(r.status, 403);

    // 6. Super Admin approves with 14d export window & 30d scheduled deletion
    r = await fetch(`${base}/api/admin/closure-requests/${cls.id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        decision: "approve",
        exportWindowDays: 14,
        scheduledDeletionDays: 30,
        reviewNotes: "Export window opened for 14 days.",
      }),
    });
    assert.strictEqual(r.status, 200);
    const decided = (await r.json()).request;
    assert.strictEqual(decided.status, "export_window");
    assert(decided.exportWindowEndsAt, "Expected exportWindowEndsAt");
    assert(decided.scheduledDeletionAt, "Expected scheduledDeletionAt");

    console.log("PHASE14_EXIT_EXPORT_TESTS_ALL_PASS (9/9 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
