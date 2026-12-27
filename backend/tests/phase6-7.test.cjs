const assert = require("assert");
const { createApp } = require("../dist/backend/src/app.js");

async function login(base, identifier, password, portal) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password, portal }),
  });
  assert.strictEqual(r.status, 200, `Login failed for ${identifier}`);
  const setCookie = r.headers.get("set-cookie") || "";
  return setCookie.split(";")[0];
}

(async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // =========================================================================
    // PHASE 6: MULTI-TENANT SECURITY (Business A vs Business B vs Super Admin)
    // =========================================================================
    const cookieBizA = await login(base, "fitness", "fitness123", "business");
    const cookieBizB = await login(base, "coaching", "coaching123", "business");
    const cookieAdmin = await login(base, "admin", "admin123", "admin");

    // 1. Business A gets its own context (biz-1)
    let r = await fetch(`${base}/api/business/context`, { headers: { Cookie: cookieBizA } });
    assert.strictEqual(r.status, 200);
    const ctxA = await r.json();
    assert.strictEqual(ctxA.businessId, "biz-1");

    // 2. Business A attempting to spoof ?businessId=biz-2 -> 403 TENANT_ISOLATION_VIOLATION
    r = await fetch(`${base}/api/business/context?businessId=biz-2`, {
      headers: { Cookie: cookieBizA },
    });
    assert.strictEqual(r.status, 403, "Cross-tenant query spoof must be blocked with 403");

    // 3. Business A attempting to access Business B record -> 404
    r = await fetch(`${base}/api/business/tenant-check/biz-2`, {
      headers: { Cookie: cookieBizA },
    });
    assert.strictEqual(r.status, 404, "Business A must not access Business B record");

    // 4. Business B accessing its own record -> 200
    r = await fetch(`${base}/api/business/tenant-check/biz-2`, {
      headers: { Cookie: cookieBizB },
    });
    assert.strictEqual(r.status, 200);

    // 5. Business A blocked from ALL Super Admin endpoints -> 403
    r = await fetch(`${base}/api/admin/dashboard`, { headers: { Cookie: cookieBizA } });
    assert.strictEqual(r.status, 403, "Business Admin must never access /api/admin/*");

    // 6. Feature Access enforcement: Business B has publicWebsiteEnabled=false -> 403; Business A -> 200
    r = await fetch(`${base}/api/business/public-website/status`, {
      headers: { Cookie: cookieBizB },
    });
    assert.strictEqual(r.status, 403, "Disabled feature must return 403 on direct API call");
    r = await fetch(`${base}/api/business/public-website/status`, {
      headers: { Cookie: cookieBizA },
    });
    assert.strictEqual(r.status, 200);

    // =========================================================================
    // PHASE 7: SUPER ADMIN PORTAL APIs (5 Modules)
    // =========================================================================
    // 7. Dashboard KPIs
    r = await fetch(`${base}/api/admin/dashboard`, { headers: { Cookie: cookieAdmin } });
    assert.strictEqual(r.status, 200);
    const dash = await r.json();
    assert(dash.kpis.totalBusinesses >= 3);
    assert(dash.kpis.mrr > 0);

    // 8. Create a new Business (with Argon2id password)
    r = await fetch(`${base}/api/admin/businesses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        name: "Zen Yoga Studio",
        ownerName: "Meera Nair",
        category: "studio",
        phone: "9876500112",
        email: "meera@zenyoga.in",
        subscriptionPlan: "Growth",
        adminUsername: "zenyoga",
        adminPassword: "StrongPassword!2026",
      }),
    });
    assert.strictEqual(r.status, 201);
    const createdBiz = (await r.json()).business;
    assert.strictEqual(createdBiz.name, "Zen Yoga Studio");

    // 9. Toggle Feature Access (enable paymentReceiptEnabled & birthdayRemindersEnabled)
    r = await fetch(`${base}/api/admin/businesses/${createdBiz.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        features: { paymentReceiptEnabled: true, birthdayRemindersEnabled: true },
      }),
    });
    assert.strictEqual(r.status, 200);
    const updatedBiz = (await r.json()).business;
    assert.strictEqual(updatedBiz.features.paymentReceiptEnabled, true);
    assert.strictEqual(updatedBiz.features.birthdayRemindersEnabled, true);

    // 10. Record SaaS Payment & Renew Subscription
    r = await fetch(`${base}/api/admin/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        businessId: createdBiz.id,
        planName: "Growth",
        amount: 1999,
        paymentMethod: "upi",
        referenceNo: "UPI/ZEN123",
      }),
    });
    assert.strictEqual(r.status, 201);

    r = await fetch(`${base}/api/admin/renewals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        businessId: createdBiz.id,
        planName: "Growth",
        durationDays: 30,
        billingAmount: 1999,
      }),
    });
    assert.strictEqual(r.status, 200);

    // 11. System Announcement publish & cancel
    r = await fetch(`${base}/api/admin/announcements`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({
        title: "Scheduled Maintenance",
        message: "Short maintenance window on Sunday 2 AM IST.",
        announcementType: "maintenance",
        audienceType: "all",
        status: "active",
      }),
    });
    assert.strictEqual(r.status, 201);
    const ann = (await r.json()).announcement;

    r = await fetch(`${base}/api/admin/announcements/${ann.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieAdmin },
      body: JSON.stringify({ status: "cancelled" }),
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.json()).announcement.status, "cancelled");

    console.log("PHASE6_AND_PHASE7_TESTS_ALL_PASS (11/11 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
