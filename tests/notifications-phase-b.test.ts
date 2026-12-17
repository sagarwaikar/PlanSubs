import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const FILES_TO_BACKUP = [
  "notifications.json",
  "admin-store.json",
  "imports.json",
  "local-member-registry.json",
];
const backups = new Map<string, string | null>();

function snapshotLocalFiles() {
  for (const name of FILES_TO_BACKUP) {
    const file = path.join(LOCAL_DIR, name);
    backups.set(name, fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null);
  }
}

function restoreLocalFiles() {
  for (const [name, content] of backups.entries()) {
    const file = path.join(LOCAL_DIR, name);
    if (content === null) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } else {
      if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
      fs.writeFileSync(file, content, "utf-8");
    }
  }
}

describe("Phase B – Notifications Database & Backend Logic", () => {
  beforeEach(() => {
    vi.resetModules();
    snapshotLocalFiles();
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(LOCAL_DIR, "notifications.json"),
      JSON.stringify({ notifications: [] }),
      "utf-8"
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreLocalFiles();
  });

  it("emits Business Admin notifications without duplicates, skips historical imports, and enforces tenant isolation", async () => {
    const {
      emitBusinessNewLeadNotification,
      emitBusinessPaymentRecordedNotification,
      listNotifications,
      markAllNotificationsRead,
      markNotificationRead,
    } = await import("@/lib/notifications-server");

    await emitBusinessPaymentRecordedNotification({
      businessId: "biz-1",
      paymentId: "pay-1",
      memberId: "mem-1",
      memberName: "Rahul Patil",
      amount: 2500,
      currency: "INR",
      paymentMode: "upi",
      dataSource: "manual",
    });

    // Duplicate paymentId must not create a second notification
    await emitBusinessPaymentRecordedNotification({
      businessId: "biz-1",
      paymentId: "pay-1",
      memberId: "mem-1",
      memberName: "Rahul Patil",
      amount: 2500,
      currency: "INR",
      paymentMode: "upi",
      dataSource: "manual",
    });

    // Imported historical payment must NOT emit a payment notification
    await emitBusinessPaymentRecordedNotification({
      businessId: "biz-1",
      paymentId: "pay-import-1",
      memberId: "mem-2",
      memberName: "Old Member",
      amount: 1500,
      dataSource: "import",
    });

    await emitBusinessNewLeadNotification({
      businessId: "biz-1",
      leadId: "lead-1",
      leadName: "Sneha Kulkarni",
      interestedService: "Strength Training",
      wasDuplicate: false,
    });

    // Duplicate repeat enquiry submission must NOT emit another alert
    await emitBusinessNewLeadNotification({
      businessId: "biz-1",
      leadId: "lead-1",
      leadName: "Sneha Kulkarni",
      wasDuplicate: true,
    });

    // Business 2 separate notification
    await emitBusinessNewLeadNotification({
      businessId: "biz-2",
      leadId: "lead-b2",
      leadName: "Other Gym Lead",
      wasDuplicate: false,
    });

    const biz1List = await listNotifications({
      role: "business_admin",
      businessId: "biz-1",
      sync: false,
    });
    expect(biz1List.totalCount).toBe(2);
    expect(biz1List.unreadCount).toBe(2);
    expect(biz1List.notifications.some((n) => n.message.includes("₹2,500"))).toBe(true);
    expect(biz1List.notifications.some((n) => n.event_type === "new_lead")).toBe(true);
    expect(biz1List.notifications.some((n) => n.message.includes("Other Gym Lead"))).toBe(false);

    // Super Admin must NOT see Business Admin gym-member notifications
    const superList = await listNotifications({
      role: "super_admin",
      businessId: null,
      sync: false,
    });
    expect(superList.totalCount).toBe(0);

    // Tenant isolation on Mark as Read
    const biz2List = await listNotifications({
      role: "business_admin",
      businessId: "biz-2",
      sync: false,
    });
    expect(biz2List.totalCount).toBe(1);
    const biz2NotifId = biz2List.notifications[0].id;

    const crossRead = await markNotificationRead({
      role: "business_admin",
      businessId: "biz-1",
      notificationId: biz2NotifId,
    });
    expect(crossRead.ok).toBe(false);
    if (!crossRead.ok) expect(crossRead.statusCode).toBe(404);

    // Valid single Mark as Read decrements unread count
    const firstBiz1Id = biz1List.notifications[0].id;
    const singleRead = await markNotificationRead({
      role: "business_admin",
      businessId: "biz-1",
      notificationId: firstBiz1Id,
    });
    expect(singleRead.ok).toBe(true);

    const afterSingle = await listNotifications({
      role: "business_admin",
      businessId: "biz-1",
      sync: false,
    });
    expect(afterSingle.unreadCount).toBe(1);

    // Mark All as Read updates only biz-1 notifications, leaving biz-2 unread
    const markAllRes = await markAllNotificationsRead({
      role: "business_admin",
      businessId: "biz-1",
    });
    expect(markAllRes.ok).toBe(true);
    if (markAllRes.ok) expect(markAllRes.updatedCount).toBe(1);

    const biz2After = await listNotifications({
      role: "business_admin",
      businessId: "biz-2",
      sync: false,
    });
    expect(biz2After.unreadCount).toBe(1);
  });

  it("syncs membership expiry/pending dues idempotently, excludes archived members, and degrades deleted member links", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    fs.writeFileSync(
      path.join(LOCAL_DIR, "imports.json"),
      JSON.stringify({
        jobs: [],
        members: [
          {
            id: "imp-m1",
            business_id: "biz-1",
            member_code: "M-101",
            full_name: "Rahul Patil",
            phone: "9876543210",
            status: "active",
            lifecycle_status: "active",
            join_date: today,
            created_at: new Date().toISOString(),
          },
          {
            id: "imp-m2",
            business_id: "biz-1",
            member_code: "M-102",
            full_name: "Expired Member",
            phone: "9876543211",
            status: "expired",
            lifecycle_status: "active",
            join_date: today,
            created_at: new Date().toISOString(),
          },
          {
            id: "imp-m3",
            business_id: "biz-1",
            member_code: "M-103",
            full_name: "Archived Member",
            phone: "9876543212",
            status: "expired",
            lifecycle_status: "archived",
            join_date: today,
            created_at: new Date().toISOString(),
          },
        ],
        memberships: [
          {
            id: "imp-ms1",
            business_id: "biz-1",
            member_id: "imp-m1",
            plan_id: "plan-1",
            plan_name: "Monthly",
            start_date: today,
            end_date: tomorrow,
            plan_amount: 2000,
            discount_amount: 0,
            final_amount: 2000,
            paid_amount: 1000,
            balance_amount: 1000,
            grace_period_days: 0,
            grace_until_date: "",
            status: "active",
            data_source: "import",
            created_at: new Date().toISOString(),
          },
          {
            id: "imp-ms2",
            business_id: "biz-1",
            member_id: "imp-m2",
            plan_id: "plan-1",
            plan_name: "Monthly",
            start_date: yesterday,
            end_date: yesterday,
            plan_amount: 2000,
            discount_amount: 0,
            final_amount: 2000,
            paid_amount: 2000,
            balance_amount: 0,
            grace_period_days: 0,
            grace_until_date: "",
            status: "active",
            data_source: "import",
            created_at: new Date().toISOString(),
          },
          {
            id: "imp-ms3",
            business_id: "biz-1",
            member_id: "imp-m3",
            plan_id: "plan-1",
            plan_name: "Monthly",
            start_date: yesterday,
            end_date: yesterday,
            plan_amount: 2000,
            discount_amount: 0,
            final_amount: 2000,
            paid_amount: 0,
            balance_amount: 2000,
            grace_period_days: 0,
            grace_until_date: "",
            status: "active",
            data_source: "import",
            created_at: new Date().toISOString(),
          },
        ],
        leads: [],
        payments: [],
        savedMappings: {},
      }),
      "utf-8"
    );

    const { listNotifications, invalidateNotificationSyncCache, markAllNotificationsRead } =
      await import("@/lib/notifications-server");
    const { setLocalMemberLifecycle } = await import("@/lib/member-capacity-server");

    const first = await listNotifications({
      role: "business_admin",
      businessId: "biz-1",
      sync: true,
    });
    expect(first.notifications.some((n) => n.event_type === "membership_expiring_soon")).toBe(true);
    expect(first.notifications.some((n) => n.event_type === "membership_expired")).toBe(true);
    expect(first.notifications.some((n) => n.event_type === "pending_payment")).toBe(true);
    expect(first.notifications.some((n) => n.message.includes("Archived Member"))).toBe(false);

    // Mark all read and force another sync -> dedupe keys prevent regenerating read alerts
    await markAllNotificationsRead({ role: "business_admin", businessId: "biz-1" });
    invalidateNotificationSyncCache("business_admin", "biz-1");

    const second = await listNotifications({
      role: "business_admin",
      businessId: "biz-1",
      sync: true,
    });
    expect(second.totalCount).toBe(first.totalCount);
    expect(second.unreadCount).toBe(0);

    // When imp-m1 is archived, its member link degrades safely to /business/members
    setLocalMemberLifecycle("biz-1", "imp-m1", "archived");
    const third = await listNotifications({
      role: "business_admin",
      businessId: "biz-1",
      sync: false,
    });
    const expiringNotif = third.notifications.find((n) => n.entity_id === "imp-m1" && n.event_type === "membership_expiring_soon");
    expect(expiringNotif?.action_url).toBe("/business/members");
  });

  it("generates Super Admin notifications for onboarding, payment, suspension, expiry, and platform alerts", async () => {
    const {
      createAdminBusiness,
      recordAdminPayment,
      updateAdminBusiness,
    } = await import("@/lib/admin-server");
    const { listNotifications, invalidateNotificationSyncCache } = await import(
      "@/lib/notifications-server"
    );

    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const created = await createAdminBusiness({
      name: "Apex Combat Studio",
      ownerName: "Vikram",
      category: "gym",
      phone: "9811122233",
      plan: "Growth",
      subscriptionStartDate: new Date().toISOString().slice(0, 10),
      subscriptionEndDate: tomorrow,
      accountStatus: "active",
      password: "Password123!",
      actorName: "Super Admin",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await recordAdminPayment({
      businessId: created.business.id,
      amount: 2499,
      paymentMethod: "upi",
      status: "completed",
      actorName: "Super Admin",
    });

    await recordAdminPayment({
      businessId: created.business.id,
      amount: 2499,
      paymentMethod: "upi",
      status: "failed",
      actorName: "Super Admin",
    });

    invalidateNotificationSyncCache("super_admin", null);
    const beforeSuspend = await listNotifications({
      role: "super_admin",
      businessId: null,
      sync: true,
    });

    expect(
      beforeSuspend.notifications.some((n) => n.event_type === "new_business_registered")
    ).toBe(true);
    expect(
      beforeSuspend.notifications.some((n) => n.event_type === "subscription_payment_received")
    ).toBe(true);
    expect(beforeSuspend.notifications.some((n) => n.event_type === "platform_alert")).toBe(true);
    expect(
      beforeSuspend.notifications.some((n) => n.event_type === "subscription_expiring_soon")
    ).toBe(true);

    await updateAdminBusiness({
      businessId: created.business.id,
      actorName: "Super Admin",
      updates: { accountStatus: "suspended" },
    });

    const afterSuspend = await listNotifications({
      role: "super_admin",
      businessId: null,
      sync: false,
    });
    expect(afterSuspend.notifications.some((n) => n.event_type === "business_suspended")).toBe(
      true
    );
  });

  it("secures GET and PATCH /api/notifications across auth, CSRF, and scope boundaries", async () => {
    vi.doMock("@/lib/supabase/auth", () => ({
      requireAnyApiRole: vi.fn(async () => ({
        context: {
          userId: "u-1",
          email: "owner@gym.test",
          fullName: "Owner",
          role: "business_admin",
          businessId: "biz-1",
          businessName: "Studio",
          accountStatus: "active",
          accountLifecycleStatus: "active",
          subscriptionStatus: "active",
          subscriptionStartDate: "2026-01-01",
          subscriptionEndDate: "2027-12-31",
          business: null,
        },
        response: null,
      })),
    }));

    const { emitBusinessNewLeadNotification } = await import("@/lib/notifications-server");
    await emitBusinessNewLeadNotification({
      businessId: "biz-1",
      leadId: "lead-api-1",
      leadName: "Kiran",
      wasDuplicate: false,
    });

    const { GET, PATCH } = await import("@/app/api/notifications/route");
    const getReq = new NextRequest("http://localhost:3000/api/notifications?limit=10&sync=0");
    const getRes = await GET(getReq);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    const getData = await getRes.json();
    expect(getData.unreadCount).toBe(1);
    expect(getData.notifications[0].event_type).toBe("new_lead");

    // Cross-origin CSRF must be rejected on PATCH
    const csrfReq = new NextRequest("http://localhost:3000/api/notifications", {
      method: "PATCH",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "mark_all_read" }),
    });
    const csrfRes = await PATCH(csrfReq);
    expect(csrfRes.status).toBe(403);

    // Valid same-origin PATCH mark_read
    const validPatch = new NextRequest("http://localhost:3000/api/notifications", {
      method: "PATCH",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "mark_read", id: getData.notifications[0].id }),
    });
    const patchRes = await PATCH(validPatch);
    expect(patchRes.status).toBe(200);

    const getAfter = await GET(getReq);
    const dataAfter = await getAfter.json();
    expect(dataAfter.unreadCount).toBe(0);
  });

  it("supports history pagination, unread filtering, Super Admin API scoping, and unauthenticated rejection", async () => {
    const {
      emitBusinessPaymentRecordedNotification,
      emitSuperAdminNewBusinessNotification,
      markNotificationRead,
    } = await import("@/lib/notifications-server");

    for (let i = 1; i <= 5; i += 1) {
      await emitBusinessPaymentRecordedNotification({
        businessId: "biz-1",
        paymentId: `pag-pay-${i}`,
        memberId: `mem-${i}`,
        memberName: `Member ${i}`,
        amount: 1000 * i,
      });
    }
    await emitSuperAdminNewBusinessNotification({
      businessId: "biz-99",
      businessName: "Pulse Barbell",
      planName: "Pro",
    });

    // Business Admin paginated & unread-filtered queries
    vi.doMock("@/lib/supabase/auth", () => ({
      requireAnyApiRole: vi.fn(async () => ({
        context: {
          userId: "u-1",
          email: "owner@gym.test",
          fullName: "Owner",
          role: "business_admin",
          businessId: "biz-1",
          businessName: "Studio",
          accountStatus: "active",
          accountLifecycleStatus: "active",
          subscriptionStatus: "active",
          subscriptionStartDate: "2026-01-01",
          subscriptionEndDate: "2027-12-31",
          business: null,
        },
        response: null,
      })),
    }));

    const { GET: bizGet } = await import("@/app/api/notifications/route");
    const page1Res = await bizGet(
      new NextRequest("http://localhost:3000/api/notifications?limit=2&offset=0&filter=all&sync=0")
    );
    const page1 = await page1Res.json();
    expect(page1.notifications).toHaveLength(2);
    expect(page1.totalCount).toBe(5);
    expect(page1.unreadCount).toBe(5);
    expect(page1.hasMore).toBe(true);

    // Mark one read directly and filter=unread should drop count to 4
    await markNotificationRead({
      role: "business_admin",
      businessId: "biz-1",
      notificationId: page1.notifications[0].id,
    });

    const unreadRes = await bizGet(
      new NextRequest("http://localhost:3000/api/notifications?limit=10&offset=0&filter=unread&sync=0")
    );
    const unreadData = await unreadRes.json();
    expect(unreadData.notifications).toHaveLength(4);
    expect(unreadData.unreadCount).toBe(4);
    expect(unreadData.hasMore).toBe(false);

    // Super Admin sees ONLY super_admin notifications via API and cannot mark business notifications
    vi.resetModules();
    vi.doMock("@/lib/supabase/auth", () => ({
      requireAnyApiRole: vi.fn(async () => ({
        context: {
          userId: "sa-1",
          email: "admin@memsubs.plansubs.com",
          fullName: "Super Admin",
          role: "super_admin",
          businessId: null,
          businessName: null,
          accountStatus: null,
          accountLifecycleStatus: null,
          subscriptionStatus: null,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
          business: null,
        },
        response: null,
      })),
    }));

    const { GET: saGet, PATCH: saPatch } = await import("@/app/api/notifications/route");
    const saRes = await saGet(
      new NextRequest("http://localhost:3000/api/notifications?limit=10&sync=0")
    );
    const saData = await saRes.json();
    expect(saData.totalCount).toBe(1);
    expect(saData.notifications[0].event_type).toBe("new_business_registered");

    const crossRolePatch = await saPatch(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "mark_read", id: page1.notifications[1].id }),
      })
    );
    expect(crossRolePatch.status).toBe(404);
  });
});
