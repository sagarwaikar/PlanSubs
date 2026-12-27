import type {
  BirthdayMemberItem,
  NotificationItem,
  TodayBirthdaysResponse,
} from "@shared/types/birthdays-public";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { getLocalDateInTimezone, isBirthdayOnDate } from "../utils/birthday-date";
import { listBusinessMembers } from "./business.service";

export const DEFAULT_BIRTHDAY_TEMPLATE = `🎂 Happy Birthday, {Member Name}!

Wishing you a wonderful year filled with happiness, good health and success.

Thank you for being a part of {Business Name}. Have a fantastic birthday!

Warm wishes,
{Business Name}`;

interface DevBirthdayLog {
  businessId: string;
  memberId: string;
  birthdayDate: string;
  status: "pending" | "sent" | "dismissed";
  sentAt: string | null;
  dismissedAt: string | null;
  actedByUserId: string | null;
  actedByName: string | null;
}

// Dev-mode in-memory stores
const devBirthdayLogs = new Map<string, DevBirthdayLog>(); // `${bizId}:${memberId}:${date}`
const devBirthdayTemplates = new Map<string, string>();
const devBirthdayActiveToggle = new Map<string, boolean>();
const devReadNotificationIds = new Set<string>();

function buildWhatsAppBirthdayUrl(
  phone: string,
  template: string,
  memberName: string,
  businessName: string
): string {
  const digits = phone.replace(/\D/g, "").slice(-10);
  const text = template
    .replace(/\{Member Name\}/g, memberName)
    .replace(/\{Business Name\}/g, businessName);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(text)}`;
}

export async function getBirthdayTemplate(businessId: string): Promise<string> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const tpl = await prisma.messageTemplate.findUnique({
      where: { businessId_templateKey: { businessId, templateKey: "birthday_wish" } },
    });
    return tpl?.content || DEFAULT_BIRTHDAY_TEMPLATE;
  }
  return devBirthdayTemplates.get(businessId) || DEFAULT_BIRTHDAY_TEMPLATE;
}

export async function updateBirthdaySettings(
  businessId: string,
  input: { active?: boolean; template?: string }
): Promise<{ active: boolean; template: string }> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    if (input.active !== undefined) {
      await prisma.business.update({
        where: { id: businessId },
        data: { birthdayRemindersActive: input.active },
      });
    }
    if (input.template !== undefined) {
      await prisma.messageTemplate.upsert({
        where: { businessId_templateKey: { businessId, templateKey: "birthday_wish" } },
        create: {
          businessId,
          templateKey: "birthday_wish",
          title: "Birthday Wish",
          content: input.template,
          isDefault: false,
        },
        update: { content: input.template },
      });
    }
    const [biz, tpl] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId } }),
      getBirthdayTemplate(businessId),
    ]);
    return { active: biz?.birthdayRemindersActive ?? false, template: tpl };
  }

  if (input.active !== undefined) devBirthdayActiveToggle.set(businessId, input.active);
  if (input.template !== undefined) devBirthdayTemplates.set(businessId, input.template);
  return {
    active: devBirthdayActiveToggle.get(businessId) ?? true,
    template: devBirthdayTemplates.get(businessId) || DEFAULT_BIRTHDAY_TEMPLATE,
  };
}

export async function getTodayBirthdays(params: {
  businessId: string;
  businessName: string;
  timezone: string;
  defaultActive: boolean;
  overrideDateIso?: string;
}): Promise<TodayBirthdaysResponse> {
  const todayDate =
    params.overrideDateIso || getLocalDateInTimezone(new Date(), params.timezone || "Asia/Kolkata");
  const template = await getBirthdayTemplate(params.businessId);
  const active = env.hasDatabaseUrl
    ? params.defaultActive
    : (devBirthdayActiveToggle.get(params.businessId) ?? params.defaultActive);

  if (!active) {
    return {
      enabled: true,
      active: false,
      todayDate,
      timezone: params.timezone,
      template,
      showPopup: false,
      members: [],
    };
  }

  const allMembers = await listBusinessMembers(params.businessId);
  const birthdayMembers = allMembers.filter((m) => isBirthdayOnDate(m.dateOfBirth, todayDate));

  const logMap = new Map<
    string,
    { status: "pending" | "sent" | "dismissed"; sentAt: string | null; dismissedAt: string | null }
  >();

  if (env.hasDatabaseUrl && birthdayMembers.length > 0) {
    const prisma = getPrismaClient();
    const logs = await prisma.birthdayReminderLog.findMany({
      where: {
        businessId: params.businessId,
        birthdayDate: new Date(`${todayDate}T00:00:00.000Z`),
      },
    });
    for (const l of logs) {
      logMap.set(l.memberId, {
        status: l.status as "pending" | "sent" | "dismissed",
        sentAt: l.sentAt ? l.sentAt.toISOString() : null,
        dismissedAt: l.dismissedAt ? l.dismissedAt.toISOString() : null,
      });
    }
  } else {
    for (const m of birthdayMembers) {
      const log = devBirthdayLogs.get(`${params.businessId}:${m.id}:${todayDate}`);
      if (log) {
        logMap.set(m.id, {
          status: log.status,
          sentAt: log.sentAt,
          dismissedAt: log.dismissedAt,
        });
      }
    }
  }

  const items: BirthdayMemberItem[] = birthdayMembers.map((m) => {
    const log = logMap.get(m.id);
    return {
      memberId: m.id,
      memberCode: m.memberCode,
      fullName: m.fullName,
      phone: m.phone,
      dateOfBirth: m.dateOfBirth!,
      status: log?.status || "pending",
      sentAt: log?.sentAt || null,
      dismissedAt: log?.dismissedAt || null,
      whatsappUrl: buildWhatsAppBirthdayUrl(m.phone, template, m.fullName, params.businessName),
    };
  });

  const hasPending = items.some((i) => i.status === "pending");

  return {
    enabled: true,
    active: true,
    todayDate,
    timezone: params.timezone,
    template,
    showPopup: hasPending,
    members: items,
  };
}

export async function recordBirthdayAction(params: {
  businessId: string;
  timezone: string;
  memberId?: string;
  action: "sent" | "dismissed";
  dismissAll?: boolean;
  actorUserId: string;
  actorName: string;
  overrideDateIso?: string;
}): Promise<{ updatedCount: number }> {
  const todayDate =
    params.overrideDateIso || getLocalDateInTimezone(new Date(), params.timezone || "Asia/Kolkata");

  let targetMemberIds: string[] = [];
  if (params.dismissAll) {
    const allMembers = await listBusinessMembers(params.businessId);
    targetMemberIds = allMembers
      .filter((m) => isBirthdayOnDate(m.dateOfBirth, todayDate))
      .map((m) => m.id);
  } else if (params.memberId) {
    // Verify member belongs to this business
    const allMembers = await listBusinessMembers(params.businessId);
    if (!allMembers.some((m) => m.id === params.memberId)) {
      return { updatedCount: 0 };
    }
    targetMemberIds = [params.memberId];
  }

  const now = new Date();
  for (const memberId of targetMemberIds) {
    if (env.hasDatabaseUrl) {
      const prisma = getPrismaClient();
      await prisma.birthdayReminderLog.upsert({
        where: {
          businessId_memberId_birthdayDate: {
            businessId: params.businessId,
            memberId,
            birthdayDate: new Date(`${todayDate}T00:00:00.000Z`),
          },
        },
        create: {
          businessId: params.businessId,
          memberId,
          birthdayDate: new Date(`${todayDate}T00:00:00.000Z`),
          status: params.action,
          sentAt: params.action === "sent" ? now : null,
          dismissedAt: params.action === "dismissed" ? now : null,
          actedByUserId: params.actorUserId,
          actedByName: params.actorName,
        },
        update: {
          status: params.action,
          ...(params.action === "sent" ? { sentAt: now } : { dismissedAt: now }),
          actedByUserId: params.actorUserId,
          actedByName: params.actorName,
        },
      });
    } else {
      const key = `${params.businessId}:${memberId}:${todayDate}`;
      const prev = devBirthdayLogs.get(key);
      devBirthdayLogs.set(key, {
        businessId: params.businessId,
        memberId,
        birthdayDate: todayDate,
        status: params.action,
        sentAt: params.action === "sent" ? now.toISOString() : prev?.sentAt || null,
        dismissedAt: params.action === "dismissed" ? now.toISOString() : prev?.dismissedAt || null,
        actedByUserId: params.actorUserId,
        actedByName: params.actorName,
      });
    }
  }

  return { updatedCount: targetMemberIds.length };
}

// ============================================================================
// UNIFIED NOTIFICATION BELL (reuses existing notifications model + birthdays)
// ============================================================================

export async function listUnifiedNotifications(params: {
  role: "super_admin" | "business_admin";
  businessId: string | null;
  businessName?: string;
  timezone?: string;
  birthdayEnabled?: boolean;
  birthdayActive?: boolean;
}): Promise<NotificationItem[]> {
  const items: NotificationItem[] = [];

  if (params.role === "business_admin" && params.businessId) {
    if (params.birthdayEnabled && params.birthdayActive) {
      const bdays = await getTodayBirthdays({
        businessId: params.businessId,
        businessName: params.businessName || "Your Workspace",
        timezone: params.timezone || "Asia/Kolkata",
        defaultActive: true,
      });
      if (bdays.members.length > 0) {
        const notifId = `bday-${params.businessId}-${bdays.todayDate}`;
        items.push({
          id: notifId,
          eventType: "birthday_reminder",
          severity: "info",
          title: `🎂 ${bdays.members.length} Member Birthday${bdays.members.length === 1 ? "" : "s"} Today`,
          message: bdays.members.map((m) => m.fullName).join(", "),
          actionUrl: "/business/members",
          isRead: devReadNotificationIds.has(notifId),
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (env.hasDatabaseUrl) {
      const prisma = getPrismaClient();
      const rows = await prisma.notification.findMany({
        where: { recipientRole: "business_admin", businessId: params.businessId },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      for (const n of rows) {
        items.push({
          id: n.id,
          eventType: n.eventType,
          severity: (n.severity as NotificationItem["severity"]) || "info",
          title: n.title,
          message: n.message,
          actionUrl: n.actionUrl,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        });
      }
    }
  }

  return items;
}

export async function markNotificationRead(id: string): Promise<void> {
  devReadNotificationIds.add(id);
  if (env.hasDatabaseUrl && !id.startsWith("bday-")) {
    const prisma = getPrismaClient();
    await prisma.notification.updateMany({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
  }
}
