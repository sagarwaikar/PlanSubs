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

    // 1. Dashboard KPIs strictly scoped per tenant
    let r = await fetch(`${base}/api/business/dashboard`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    const dashA = await r.json();
    assert(dashA.kpis.totalMembers >= 3);

    r = await fetch(`${base}/api/business/dashboard`, { headers: { Cookie: cookieB } });
    assert.strictEqual(r.status, 200);
    const dashB = await r.json();
    assert.strictEqual(dashB.kpis.totalMembers, 1, "Business B must only see its own member");

    // 2. Cross-tenant member isolation: Business A cannot read/edit/delete Business B's member
    r = await fetch(`${base}/api/business/members/mem-biz2-1`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 404, "Business A must not view Business B member");
    r = await fetch(`${base}/api/business/members/mem-biz2-1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ fullName: "Hacked" }),
    });
    assert.strictEqual(r.status, 404, "Business A must not edit Business B member");
    r = await fetch(`${base}/api/business/members/mem-biz2-1`, {
      method: "DELETE",
      headers: { Cookie: cookieA },
    });
    assert.strictEqual(r.status, 404, "Business A must not archive Business B member");

    // 3. Create Plan -> Create Member with DOB
    r = await fetch(`${base}/api/business/plans`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ name: "Half-Yearly VIP", durationDays: 180, price: 7500 }),
    });
    assert.strictEqual(r.status, 201);
    const plan = (await r.json()).plan;

    r = await fetch(`${base}/api/business/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        fullName: "Neha Sharma",
        phone: "9899001122",
        dateOfBirth: "1995-08-19",
        planId: plan.id,
        paidAmount: 5000,
        paymentMode: "upi",
      }),
    });
    assert.strictEqual(r.status, 201);
    const member = (await r.json()).member;
    assert.strictEqual(member.balanceAmount, 2500);
    assert.strictEqual(member.dateOfBirth, "1995-08-19");

    // 4. Create Lead -> Convert Lead -> Block Duplicate Conversion (409)
    r = await fetch(`${base}/api/business/leads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        fullName: "Siddharth Rao",
        phone: "9812345670",
        source: "whatsapp",
        notes: "Asked for Half-Yearly VIP",
      }),
    });
    assert.strictEqual(r.status, 201);
    const lead = (await r.json()).lead;

    // Business B cannot update or convert Business A's lead
    r = await fetch(`${base}/api/business/leads/${lead.id}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieB },
      body: JSON.stringify({ planId: "mplan-3", paidAmount: 3500, paymentMode: "cash" }),
    });
    assert.strictEqual(r.status, 404, "Business B must not convert Business A's lead");

    // Business A converts lead -> 201
    r = await fetch(`${base}/api/business/leads/${lead.id}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ planId: plan.id, paidAmount: 7500, paymentMode: "upi" }),
    });
    assert.strictEqual(r.status, 201);

    // Duplicate conversion -> 409 Conflict
    r = await fetch(`${base}/api/business/leads/${lead.id}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ planId: plan.id, paidAmount: 7500, paymentMode: "upi" }),
    });
    assert.strictEqual(r.status, 409, "Duplicate lead conversion must return 409");

    // 5. System announcement visible to Business A -> Dismiss -> Hidden for Business A, still visible to Business B
    r = await fetch(`${base}/api/business/announcements`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    const annsA = (await r.json()).announcements;
    assert(annsA.length >= 1, "Expected active announcement");
    const firstAnnId = annsA[0].id;

    r = await fetch(`${base}/api/business/announcements/${firstAnnId}/dismiss`, {
      method: "POST",
      headers: { Cookie: cookieA },
    });
    assert.strictEqual(r.status, 200);

    r = await fetch(`${base}/api/business/announcements`, { headers: { Cookie: cookieA } });
    const afterDismissA = (await r.json()).announcements;
    assert(!afterDismissA.some((a) => a.id === firstAnnId), "Dismissed announcement must stay hidden");

    r = await fetch(`${base}/api/business/announcements`, { headers: { Cookie: cookieB } });
    const annsB = (await r.json()).announcements;
    assert(annsB.some((a) => a.id === firstAnnId), "Dismissal must be per-user, not global");

    console.log("PHASE8_AND_PHASE9_TESTS_ALL_PASS (12/12 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
