/**
 * Safe 5,000-member performance test seeder for an ISOLATED test MySQL database.
 *
 * Safety guards:
 * - Refuses to run unless MEMSUBS_ALLOW_PERF_SEED=1 is explicitly set.
 * - Refuses to run unless DATABASE_URL targets a database whose name contains "test".
 *
 * Usage:
 *   DATABASE_URL="mysql://user:pass@127.0.0.1:3306/memsubs_test" \
 *   MEMSUBS_ALLOW_PERF_SEED=1 \
 *   npx tsx scripts/seed-perf-test.ts
 */
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const TOTAL_MEMBERS = Number(process.env.PERF_SEED_COUNT || 5000);
const BATCH_SIZE = 500;

function assertSafeTestDatabase(url: string | undefined) {
  if (process.env.MEMSUBS_ALLOW_PERF_SEED !== "1") {
    throw new Error("Refusing to seed: set MEMSUBS_ALLOW_PERF_SEED=1 to confirm test DB target.");
  }
  if (!url) {
    throw new Error("DATABASE_URL is required and must point to a separate test MySQL database.");
  }
  let dbName = "";
  try {
    dbName = new URL(url).pathname.replace(/^\//, "").toLowerCase();
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (!dbName || !dbName.includes("test")) {
    throw new Error(
      `Safety block: database "${dbName || "(empty)"}" does not contain "test". Never run against production.`
    );
  }
}

async function main() {
  assertSafeTestDatabase(process.env.DATABASE_URL);

  const prisma = new PrismaClient();
  const startedAt = Date.now();
  try {
    const businessId = "perf-test-biz-0001";
    const planId = "perf-test-plan-0001";

    await prisma.business.upsert({
      where: { id: businessId },
      update: {},
      create: {
        id: businessId,
        businessCode: "BIZ-PERF-001",
        name: "MemSubs Performance Test Centre",
        ownerName: "Perf Test Admin",
        category: "other",
        phone: "+91 90000 00000",
        email: "perf-test@memsubs.local",
        status: "active",
        accountStatus: "active",
        accountLifecycleStatus: "active",
        subscriptionPlan: "Enterprise",
        subscriptionStatus: "active",
        currency: "INR",
        timezone: "Asia/Kolkata",
        publicEnquirySlug: "perf-test-centre",
        publicEnquiryEnabled: true,
        leadsManagementEnabled: true,
        publicEnquiryFeatureEnabled: true,
      },
    });

    await prisma.membershipPlan.upsert({
      where: { id: planId },
      update: {},
      create: {
        id: planId,
        businessId,
        name: "Monthly Performance Plan",
        durationDays: 30,
        price: 1500,
        gracePeriodDays: 3,
        isActive: true,
      },
    });

    const today = new Date();
    const statuses = ["active", "active", "active", "expiring_soon", "expired"] as const;

    for (let offset = 0; offset < TOTAL_MEMBERS; offset += BATCH_SIZE) {
      const count = Math.min(BATCH_SIZE, TOTAL_MEMBERS - offset);
      const membersBatch = [];
      const membershipsBatch = [];
      const paymentsBatch = [];

      for (let i = 0; i < count; i++) {
        const num = offset + i + 1;
        const memberId = crypto.randomUUID();
        const membershipId = crypto.randomUUID();
        const phoneDigits = String(9000000000 + num);
        const status = statuses[num % statuses.length];
        const startDate = new Date(today.getTime() - (num % 25) * 86_400_000);
        const endDate = new Date(startDate.getTime() + 30 * 86_400_000);
        const graceUntilDate = new Date(endDate.getTime() + 3 * 86_400_000);
        const paidAmount = num % 4 === 0 ? 750 : 1500;
        const balanceAmount = 1500 - paidAmount;

        membersBatch.push({
          id: memberId,
          businessId,
          memberCode: `PT-${String(num).padStart(5, "0")}`,
          fullName: `Test Member ${num}`,
          phone: `+91 ${phoneDigits}`,
          phoneDigits,
          joinDate: startDate,
          status,
          lifecycleStatus: "active",
        });

        membershipsBatch.push({
          id: membershipId,
          businessId,
          memberId,
          planId,
          startDate,
          endDate,
          graceUntilDate,
          planFee: 1500,
          discount: 0,
          finalAmount: 1500,
          paidAmount,
          balanceAmount,
          status: status === "expired" ? "expired" : "active",
          actionType: "initial",
        });

        paymentsBatch.push({
          id: crypto.randomUUID(),
          businessId,
          membershipId,
          memberId,
          amount: paidAmount,
          paymentMode: num % 2 === 0 ? "upi" : "cash",
          transactionRef: `PERF-${num}`,
          status: balanceAmount === 0 ? "paid" : "partial",
          paidAt: startDate,
        });
      }

      await prisma.member.createMany({ data: membersBatch, skipDuplicates: true });
      await prisma.membership.createMany({ data: membershipsBatch, skipDuplicates: true });
      await prisma.memberPayment.createMany({ data: paymentsBatch, skipDuplicates: true });
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
    console.log(
      `Seeded ${TOTAL_MEMBERS} members, memberships, and payments into test business "${businessId}" in ${elapsedSec}s.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
