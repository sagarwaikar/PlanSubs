const assert = require("assert");
const { isBirthdayOnDate } = require("../dist/backend/src/utils/birthday-date.js");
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
  // 1. Leap-year birthday matcher unit assertions
  assert.strictEqual(isBirthdayOnDate("1996-02-29", "2026-02-28"), true, "Feb 29 celebrates on Feb 28 in non-leap year");
  assert.strictEqual(isBirthdayOnDate("1996-02-29", "2028-02-29"), true, "Feb 29 celebrates on Feb 29 in leap year");
  assert.strictEqual(isBirthdayOnDate("1996-02-29", "2028-02-28"), false, "Feb 29 does not double-fire on Feb 28 in leap year");
  assert.strictEqual(isBirthdayOnDate("1998-05-14", "2026-05-14"), true);
  assert.strictEqual(isBirthdayOnDate("1998-05-14", "2026-05-15"), false);

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const cookieA = await login(base, "fitness", "fitness123", "business");
    const cookieB = await login(base, "coaching", "coaching123", "business");

    // 2. Business B (birthdayRemindersEnabled=false) gets 403
    let r = await fetch(`${base}/api/business/birthdays/today`, { headers: { Cookie: cookieB } });
    assert.strictEqual(r.status, 403, "Disabled birthday reminders must return 403");

    // 3. Business A sees today's birthday (mem-1 Aarav Deshmukh) + showPopup=true + WhatsApp wa.me link
    r = await fetch(`${base}/api/business/birthdays/today`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    const bdays = await r.json();
    assert.strictEqual(bdays.showPopup, true);
    assert(bdays.members.some((m) => m.memberId === "mem-1"), "Expected mem-1 birthday today");
    assert(
      bdays.members[0].whatsappUrl.startsWith("https://wa.me/91"),
      "Expected wa.me WhatsApp URL"
    );

    // 4. Unified Notification Bell includes today's birthday notification
    r = await fetch(`${base}/api/notifications`, { headers: { Cookie: cookieA } });
    assert.strictEqual(r.status, 200);
    const notifs = (await r.json()).notifications;
    assert(notifs.some((n) => n.eventType === "birthday_reminder"), "Birthday must appear in Notification Bell");

    // 5. Mark as Sent -> showPopup becomes false (no repeated popup on same day)
    r = await fetch(`${base}/api/business/birthdays/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ memberId: "mem-1", action: "sent" }),
    });
    assert.strictEqual(r.status, 200);

    r = await fetch(`${base}/api/business/birthdays/today`, { headers: { Cookie: cookieA } });
    const bdaysAfter = await r.json();
    assert.strictEqual(bdaysAfter.showPopup, false, "Popup must not reopen once handled today");
    assert.strictEqual(bdaysAfter.members[0].status, "sent");

    // 6. Public Website: published `elite` -> 200; unpublished `apex` -> 404
    r = await fetch(`${base}/api/public/website/elite`);
    assert.strictEqual(r.status, 200);
    const site = (await r.json()).website;
    assert.strictEqual(site.businessName, "Elite Fitness & CrossFit Gym");

    r = await fetch(`${base}/api/public/website/apex`);
    assert.strictEqual(r.status, 404, "Unpublished website must return 404");

    // 7. Public Website Enquiry -> lands directly in Elite Fitness Leads with source="public_website"
    r = await fetch(`${base}/api/public/website/elite/enquiry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Vikram Public Visitor",
        phone: "9876009988",
        message: "Interested in morning CrossFit batch",
      }),
    });
    assert.strictEqual(r.status, 201);

    r = await fetch(`${base}/api/business/leads`, { headers: { Cookie: cookieA } });
    const leadsA = (await r.json()).leads;
    assert(
      leadsA.some(
        (l) => l.fullName === "Vikram Public Visitor" && l.source === "public_website"
      ),
      "Public enquiry must appear in Business A Leads"
    );

    // Ensure Business B does NOT see Business A's public enquiry lead
    r = await fetch(`${base}/api/business/leads`, { headers: { Cookie: cookieB } });
    const leadsB = (await r.json()).leads;
    assert(
      !leadsB.some((l) => l.fullName === "Vikram Public Visitor"),
      "Tenant isolation: Business B must never see Business A's public enquiry"
    );

    console.log("PHASE12_AND_PHASE13_TESTS_ALL_PASS (12/12 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
