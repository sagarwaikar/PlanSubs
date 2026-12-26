import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mockRequireApiRole = vi.fn();
vi.mock("@/lib/supabase/auth", () => ({
  requireApiRole: (...args: unknown[]) => mockRequireApiRole(...args),
}));

import {
  createSystemAnnouncement,
  dismissAnnouncementForUser,
  getActiveAnnouncementsForBusinessUser,
  listAdminSystemAnnouncements,
  updateSystemAnnouncement,
} from "@/lib/system-announcements-server";
import {
  isoToIstDatetimeLocal,
  parseAnnouncementDateTime,
} from "@/lib/system-announcements";

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "system-announcements.json");

describe("Central System Announcement Banner — Lifecycle, Audience, Dismissal & RBAC", () => {
  let backup: string | null = null;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.DATABASE_URL;
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    backup = fs.existsSync(LOCAL_FILE) ? fs.readFileSync(LOCAL_FILE, "utf-8") : null;
    if (fs.existsSync(LOCAL_FILE)) fs.unlinkSync(LOCAL_FILE);
    mockRequireApiRole.mockReset();
  });

  afterEach(() => {
    if (backup === null) {
      if (fs.existsSync(LOCAL_FILE)) fs.unlinkSync(LOCAL_FILE);
    } else {
      fs.mkdirSync(LOCAL_DIR, { recursive: true });
      fs.writeFileSync(LOCAL_FILE, backup, "utf-8");
    }
    process.env = originalEnv;
  });

  it("handles Asia/Kolkata (IST) datetime parsing and round-trip formatting", () => {
    const iso = parseAnnouncementDateTime("2026-12-24T23:00");
    expect(iso).toBe("2026-12-24T17:30:00.000Z");
    expect(isoToIstDatetimeLocal(iso)).toBe("2026-12-24T23:00");
  });

  it("creates draft (hidden), publishes immediately (visible), and expires/cancels cleanly", async () => {
    const t0 = new Date("2026-12-23T15:00:00.000Z");

    // 1. Draft announcement is NOT visible to Business Admin
    const draftRes = await createSystemAnnouncement({
      input: {
        title: "Upcoming Year-End Notice",
        message: "Draft message not ready for tenants.",
        announcement_type: "information",
        audience_type: "all",
        publish_mode: "draft",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: t0,
    });
    expect(draftRes.ok).toBe(true);
    if (!draftRes.ok) return;
    expect(draftRes.announcement.effective_status).toBe("draft");

    const beforePublish = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "user-biz-1",
      now: t0,
    });
    expect(beforePublish).toHaveLength(0);

    // 2. Publish immediately -> visible to Business Admin
    const pubRes = await updateSystemAnnouncement({
      id: draftRes.announcement.id,
      body: { action: "publish_now" },
      now: new Date("2026-12-23T15:05:00.000Z"),
    });
    expect(pubRes.ok).toBe(true);

    const afterPublish = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "user-biz-1",
      now: new Date("2026-12-23T15:06:00.000Z"),
    });
    expect(afterPublish).toHaveLength(1);
    expect(afterPublish[0].title).toBe("Upcoming Year-End Notice");

    // 3. Cancel announcement -> disappears immediately
    const cancelRes = await updateSystemAnnouncement({
      id: draftRes.announcement.id,
      body: { action: "cancel" },
      now: new Date("2026-12-23T15:10:00.000Z"),
    });
    expect(cancelRes.ok).toBe(true);

    const afterCancel = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "user-biz-1",
      now: new Date("2026-12-23T15:11:00.000Z"),
    });
    expect(afterCancel).toHaveLength(0);
  });

  it("enforces scheduled start time and automatic expiration at end time", async () => {
    const tCreate = new Date("2026-12-23T10:00:00.000Z");
    const tStart = new Date("2026-12-23T12:00:00.000Z");
    const tEnd = new Date("2026-12-23T14:00:00.000Z");

    const sched = await createSystemAnnouncement({
      input: {
        title: "Nightly Database Upgrade",
        message: "Short maintenance window between 5:30 PM and 7:30 PM IST.",
        announcement_type: "maintenance",
        audience_type: "all",
        starts_at: tStart.toISOString(),
        ends_at: tEnd.toISOString(),
        publish_mode: "schedule",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: tCreate,
    });
    expect(sched.ok).toBe(true);
    if (!sched.ok) return;
    expect(sched.announcement.effective_status).toBe("scheduled");

    // Before start -> hidden
    expect(
      await getActiveAnnouncementsForBusinessUser({
        businessId: "biz-1",
        userId: "u1",
        now: new Date("2026-12-23T11:59:59.000Z"),
      })
    ).toHaveLength(0);

    // During active window -> visible
    const during = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: new Date("2026-12-23T12:30:00.000Z"),
    });
    expect(during).toHaveLength(1);
    expect(during[0].effective_status).toBe("active");

    // After end time -> automatically expired/completed and hidden
    const afterEnd = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: new Date("2026-12-23T14:00:01.000Z"),
    });
    expect(afterEnd).toHaveLength(0);

    const adminList = await listAdminSystemAnnouncements(new Date("2026-12-23T14:00:01.000Z"));
    expect(adminList[0].effective_status).toBe("completed");
  });

  it("persists per-user dismissal, re-shows when updated, keeps maintenance accessible, and blocks dismissing service disruption", async () => {
    const t0 = new Date("2026-12-23T15:00:00.000Z");

    const info = await createSystemAnnouncement({
      input: {
        title: "New Reports Released",
        message: "Check out the improved exports panel.",
        announcement_type: "information",
        audience_type: "all",
        publish_mode: "publish_now",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: t0,
    });
    const maint = await createSystemAnnouncement({
      input: {
        title: "Scheduled Maintenance Window",
        message: "Brief downtime expected tonight.",
        announcement_type: "maintenance",
        audience_type: "all",
        publish_mode: "publish_now",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: t0,
    });
    const outage = await createSystemAnnouncement({
      input: {
        title: "Payment Gateway Delay",
        message: "UPI confirmations may be delayed by 2 minutes.",
        announcement_type: "service_disruption",
        audience_type: "all",
        publish_mode: "publish_now",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: t0,
    });

    expect(info.ok && maint.ok && outage.ok).toBe(true);
    if (!info.ok || !maint.ok || !outage.ok) return;

    // Priority sort order: service_disruption -> maintenance -> information
    const initial = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    expect(initial.map((a) => a.announcement_type)).toEqual([
      "service_disruption",
      "maintenance",
      "information",
    ]);

    // Dismiss information for u1 -> hidden for u1, still visible for u2
    const dismissInfo = await dismissAnnouncementForUser({
      announcementId: info.announcement.id,
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    expect(dismissInfo.ok).toBe(true);

    const u1AfterDismiss = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    expect(u1AfterDismiss.some((a) => a.id === info.announcement.id)).toBe(false);

    const u2StillSees = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u2",
      now: t0,
    });
    expect(u2StillSees.some((a) => a.id === info.announcement.id)).toBe(true);

    // Updating the dismissed announcement re-displays it with the latest content
    await updateSystemAnnouncement({
      id: info.announcement.id,
      body: { message: "Updated: Check out the improved exports and attendance reports." },
      now: new Date("2026-12-23T15:05:00.000Z"),
    });
    const u1AfterUpdate = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: new Date("2026-12-23T15:06:00.000Z"),
    });
    const updatedInfo = u1AfterUpdate.find((a) => a.id === info.announcement.id);
    expect(updatedInfo?.message).toContain("Updated:");

    // Dismissing maintenance minimizes it into an accessible pill (still returned with minimized_by_user: true)
    const dismissMaint = await dismissAnnouncementForUser({
      announcementId: maint.announcement.id,
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    expect(dismissMaint.ok).toBe(true);
    const u1WithMinimized = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: new Date("2026-12-23T15:06:00.000Z"),
    });
    const maintItem = u1WithMinimized.find((a) => a.id === maint.announcement.id);
    expect(maintItem?.minimized_by_user).toBe(true);

    // Service disruption cannot be dismissed
    const dismissOutage = await dismissAnnouncementForUser({
      announcementId: outage.announcement.id,
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    expect(dismissOutage.ok).toBe(false);
    if (!dismissOutage.ok) expect(dismissOutage.statusCode).toBe(403);
  });

  it("enforces audience targeting so non-targeted businesses never see selected announcements", async () => {
    const t0 = new Date("2026-12-23T15:00:00.000Z");

    const targeted = await createSystemAnnouncement({
      input: {
        title: "Elite Fitness Pilot Notice",
        message: "Only for Elite Fitness.",
        announcement_type: "important",
        audience_type: "selected",
        target_business_ids: ["biz-1"],
        publish_mode: "publish_now",
      },
      actorUserId: "super-1",
      actorName: "Super Admin",
      now: t0,
    });
    expect(targeted.ok).toBe(true);

    const biz1 = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-1",
      userId: "u1",
      now: t0,
    });
    const biz2 = await getActiveAnnouncementsForBusinessUser({
      businessId: "biz-2",
      userId: "u2",
      now: t0,
    });
    expect(biz1).toHaveLength(1);
    expect(biz2).toHaveLength(0);
  });

  it("blocks Business Admins from accessing Super Admin announcement management APIs (403)", async () => {
    mockRequireApiRole.mockResolvedValue({
      context: null,
      response: new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
    });

    const { GET, POST } = await import("@/app/api/admin/announcements/route");
    const { PATCH } = await import("@/app/api/admin/announcements/[id]/route");

    const getRes = await GET();
    expect(getRes.status).toBe(403);

    const postRes = await POST(
      new NextRequest("http://localhost:3000/api/admin/announcements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ title: "Unauthorized", message: "Should fail" }),
      })
    );
    expect(postRes.status).toBe(403);

    const patchRes = await PATCH(
      new NextRequest("http://localhost:3000/api/admin/announcements/ann-1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "cancel" }),
      }),
      { params: Promise.resolve({ id: "ann-1" }) }
    );
    expect(patchRes.status).toBe(403);
  });
});
