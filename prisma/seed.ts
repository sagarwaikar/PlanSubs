import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

async function main() {
  // 1. Ensure default platform_settings row exists (never overwrite existing customized settings)
  await prisma.platformSetting.upsert({
    where: { key: "general_settings" },
    update: {},
    create: {
      key: "general_settings",
      value: {
        platform_name: "MemSubs",
        support_email: "support@memsubs.plansubs.com",
        default_currency: "INR",
        default_timezone: "Asia/Kolkata",
        default_trial_days: 14,
        renewal_reminder_days: 15,
        renewal_alert_template:
          "Dear {business_name} Owner, your MemSubs SaaS subscription ({plan_name}) is valid until {expiry_date}. Please renew to maintain uninterrupted access. Thank you!",
        super_admin_name: "Platform Super Admin",
        super_admin_email: "admin@memsubs.plansubs.com",
        enforce_strong_passwords: true,
        session_timeout_days: 30,
      },
    },
  });

  // 2. Seed initial SaaS plans ONLY if saas_plans table is currently empty
  const existingPlanCount = await prisma.saasPlan.count();
  if (existingPlanCount === 0) {
    await prisma.saasPlan.createMany({
      data: [
        {
          id: crypto.randomUUID(),
          name: "Starter",
          price: "999.00",
          billingCycle: "monthly",
          durationDays: 30,
          maxMembers: 100,
          maxStaff: 5,
          isPopular: false,
          isActive: true,
          features: [
            "Up to 100 Members",
            "WhatsApp Click-to-Chat Reminders",
            "Dynamic UPI QR Collection",
            "Public Enquiry Form",
            "CSV/Excel Export",
          ],
        },
        {
          id: crypto.randomUUID(),
          name: "Growth",
          price: "1999.00",
          billingCycle: "monthly",
          durationDays: 30,
          maxMembers: 500,
          maxStaff: 5,
          isPopular: true,
          isActive: true,
          features: [
            "Up to 500 Members",
            "Full Lead Pipeline & Conversion",
            "Manual & QR Attendance Module",
            "Grace Period & Renewal Tracking",
            "Priority Support",
          ],
        },
        {
          id: crypto.randomUUID(),
          name: "Pro",
          price: "3499.00",
          billingCycle: "monthly",
          durationDays: 30,
          maxMembers: 2000,
          maxStaff: 5,
          isPopular: false,
          isActive: true,
          features: [
            "Up to 2,000 Members",
            "Custom Business Branding",
            "Manual & QR Attendance Module",
            "Immutable Audit Logs",
            "Dedicated Onboarding Support",
          ],
        },
      ],
    });
  }

  // 3. Optionally bootstrap initial Super Admin ONLY when explicitly configured via env
  const bootstrapPass = process.env.MEMSUBS_BOOTSTRAP_ADMIN_PASSWORD?.trim();
  const bootstrapUser = (process.env.MEMSUBS_BOOTSTRAP_ADMIN_USERNAME || "admin")
    .trim()
    .toLowerCase();

  if (bootstrapPass) {
    if (bootstrapPass.length < 10) {
      throw new Error("MEMSUBS_BOOTSTRAP_ADMIN_PASSWORD must be at least 10 characters.");
    }
    const existingSuperAdmin = await prisma.user.findFirst({
      where: { role: "super_admin" },
      select: { id: true },
    });
    if (!existingSuperAdmin) {
      await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          username: bootstrapUser,
          email: `${bootstrapUser}@auth.memsubs.local`,
          passwordHash: hashPasswordScrypt(bootstrapPass),
          fullName: "Platform Super Admin",
          role: "super_admin",
          businessId: null,
          activeAdminBizId: null,
        },
      });
    }
  }
}

main()
  .catch((err) => {
    console.error("Prisma seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
