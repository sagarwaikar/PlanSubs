import "server-only";

import fs from "node:fs";
import path from "node:path";
import { allowLocalFallback } from "@/lib/security";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  buildMemberCapacitySummary,
  normalizePlanMaxMembers,
  parsePositiveCapacityInt,
} from "@/lib/member-capacity";
import type { MemberCapacitySummary, SaaSPlan } from "@/types";

const LOCAL_DIR = path.join(process.cwd(), ".waikora-local-data");
const LOCAL_MEMBER_REGISTRY_FILE = path.join(LOCAL_DIR, "local-member-registry.json");
const LOCAL_ADMIN_FILE = path.join(LOCAL_DIR, "admin-store.json");
const LOCAL_IMPORTS_FILE = path.join(LOCAL_DIR, "imports.json");

interface LocalMemberRegistryEntry {
  id: string;
  lifecycle_status: "active" | "archived";
}

type LocalMemberRegistry = Record<string, LocalMemberRegistryEntry[]>;

const SEED_LOCAL_MEMBER_IDS: Record<string, string[]> = {
  "biz-1": [
    "mem-1",
    "mem-2",
    "mem-3",
    "mem-4",
    "mem-5",
    "mem-6",
    "mem-7",
    "mem-8",
    "mem-9",
    "mem-10",
  ],
  "biz-2": [],
  "biz-suspended": [],
};

// In-process per-business async lock so simultaneous member creations cannot
// race past capacity validation.
const businessCapacityLocks = new Map<string, Promise<void>>();

export async function withBusinessCapacityLock<T>(
  businessId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = businessCapacityLocks.get(businessId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current, () => current);
  businessCapacityLocks.set(businessId, chained);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (businessCapacityLocks.get(businessId) === chained) {
      businessCapacityLocks.delete(businessId);
    }
  }
}

function readImportedMemberIdsByBusiness(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  try {
    if (fs.existsSync(LOCAL_IMPORTS_FILE)) {
      const raw = fs.readFileSync(LOCAL_IMPORTS_FILE, "utf-8");
      const parsed = JSON.parse(raw) as {
        members?: Array<{ id?: string; business_id?: string; lifecycle_status?: string }>;
      };
      for (const m of parsed.members ?? []) {
        if (!m?.id || !m?.business_id || m.lifecycle_status === "archived") continue;
        const set = map.get(m.business_id) ?? new Set<string>();
        set.add(m.id);
        map.set(m.business_id, set);
      }
    }
  } catch {
    // Ignore local import read error
  }
  return map;
}

function readLocalMemberRegistry(): LocalMemberRegistry {
  try {
    if (fs.existsSync(LOCAL_MEMBER_REGISTRY_FILE)) {
      const raw = fs.readFileSync(LOCAL_MEMBER_REGISTRY_FILE, "utf-8");
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as LocalMemberRegistry;
      }
    }
  } catch {
    // Fall back to seed
  }
  const seeded: LocalMemberRegistry = {};
  for (const [bizId, ids] of Object.entries(SEED_LOCAL_MEMBER_IDS)) {
    seeded[bizId] = ids.map((id) => ({ id, lifecycle_status: "active" }));
  }
  return seeded;
}

function writeLocalMemberRegistry(registry: LocalMemberRegistry) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_MEMBER_REGISTRY_FILE, JSON.stringify(registry, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to write local member registry:", err);
  }
}

function getLocalEntriesForBusiness(registry: LocalMemberRegistry, businessId: string): LocalMemberRegistryEntry[] {
  if (Array.isArray(registry[businessId])) {
    return registry[businessId];
  }
  const seedIds = SEED_LOCAL_MEMBER_IDS[businessId] ?? [];
  return seedIds.map((id) => ({ id, lifecycle_status: "active" }));
}

export function countLocalBusinessMembers(businessId: string): number {
  const registry = readLocalMemberRegistry();
  const entries = getLocalEntriesForBusiness(registry, businessId);
  const importedByBiz = readImportedMemberIdsByBusiness();
  const importedIds = importedByBiz.get(businessId) ?? new Set<string>();

  const activeIds = new Set<string>();
  const archivedIds = new Set<string>();
  for (const entry of entries) {
    if (!entry?.id) continue;
    if (entry.lifecycle_status === "archived") {
      archivedIds.add(entry.id);
    } else {
      activeIds.add(entry.id);
    }
  }
  for (const importedId of importedIds) {
    if (!archivedIds.has(importedId)) {
      activeIds.add(importedId);
    }
  }
  return activeIds.size;
}

export function registerLocalMember(businessId: string, memberId: string) {
  const registry = readLocalMemberRegistry();
  const current = getLocalEntriesForBusiness(registry, businessId).slice();
  const idx = current.findIndex((item) => item.id === memberId);
  if (idx >= 0) {
    current[idx] = { id: memberId, lifecycle_status: "active" };
  } else {
    current.push({ id: memberId, lifecycle_status: "active" });
  }
  registry[businessId] = current;
  writeLocalMemberRegistry(registry);
}

export function getLocalMemberLifecycle(
  businessId: string,
  memberId: string
): "active" | "archived" | null {
  const registry = readLocalMemberRegistry();
  const entries = getLocalEntriesForBusiness(registry, businessId);
  const found = entries.find((item) => item.id === memberId);
  if (found) return found.lifecycle_status;
  const importedByBiz = readImportedMemberIdsByBusiness();
  if (importedByBiz.get(businessId)?.has(memberId)) return "active";
  return null;
}

export function setLocalMemberLifecycle(
  businessId: string,
  memberId: string,
  lifecycleStatus: "active" | "archived"
) {
  const registry = readLocalMemberRegistry();
  const current = getLocalEntriesForBusiness(registry, businessId).slice();
  const idx = current.findIndex((item) => item.id === memberId);
  if (idx >= 0) {
    current[idx] = { id: memberId, lifecycle_status: lifecycleStatus };
  } else {
    current.push({ id: memberId, lifecycle_status: lifecycleStatus });
  }
  registry[businessId] = current;
  writeLocalMemberRegistry(registry);
}

function readLocalAdminPlansAndBusinesses(): {
  plans: Array<Pick<SaaSPlan, "id" | "name" | "max_members">>;
  businesses: Map<string, { subscription_plan: string; member_limit_override?: number | null }>;
} {
  const fallbackPlans: Array<Pick<SaaSPlan, "id" | "name" | "max_members">> = [
    { id: "saas-starter", name: "Starter", max_members: 100 },
    { id: "saas-growth", name: "Growth", max_members: 500 },
    { id: "saas-pro", name: "Pro", max_members: 2000 },
  ];
  const businesses = new Map<string, { subscription_plan: string; member_limit_override?: number | null }>();
  try {
    if (fs.existsSync(LOCAL_ADMIN_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_ADMIN_FILE, "utf-8")) as {
        saasPlans?: Array<{ id: string; name: string; max_members: number | null }>;
        businesses?: Array<{ id: string; subscription_plan?: string; member_limit_override?: number | null }>;
      };
      const plans =
        Array.isArray(parsed.saasPlans) && parsed.saasPlans.length > 0
          ? parsed.saasPlans.map((p) => ({
              id: p.id,
              name: p.name,
              max_members: normalizePlanMaxMembers(p.max_members),
            }))
          : fallbackPlans;
      for (const b of parsed.businesses ?? []) {
        businesses.set(b.id, {
          subscription_plan: String(b.subscription_plan || "Starter"),
          member_limit_override: parsePositiveCapacityInt(b.member_limit_override),
        });
      }
      return { plans, businesses };
    }
  } catch {
    // Use defaults
  }
  return { plans: fallbackPlans, businesses };
}

/**
 * Central database member count for one or more businesses.
 * Excludes archived members; never loads full member rows.
 */
export async function getBusinessMemberCountsMap(
  businessIds: string[]
): Promise<Map<string, number>> {
  const uniqueIds = Array.from(new Set(businessIds.filter(Boolean)));
  const counts = new Map<string, number>();
  if (uniqueIds.length === 0) return counts;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return counts;
    const rows = await prisma.member.groupBy({
      by: ["businessId"],
      where: {
        businessId: { in: uniqueIds },
        lifecycleStatus: { not: "archived" },
      },
      _count: { _all: true },
    });
    for (const id of uniqueIds) counts.set(id, 0);
    for (const row of rows) {
      counts.set(row.businessId, Math.max(0, Number(row._count._all || 0)));
    }
    return counts;
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) return counts;
    for (const id of uniqueIds) {
      counts.set(id, countLocalBusinessMembers(id));
    }
    return counts;
  }

  // Prefer aggregated SQL RPC (single round trip, no PostgREST row limit)
  const { data: rpcRows, error: rpcError } = await admin.rpc("get_business_member_counts", {
    p_business_ids: uniqueIds,
  });

  if (!rpcError && Array.isArray(rpcRows)) {
    for (const id of uniqueIds) counts.set(id, 0);
    for (const row of rpcRows as Array<{ business_id?: string; member_count?: number }>) {
      if (row.business_id) {
        counts.set(String(row.business_id), Math.max(0, Number(row.member_count || 0)));
      }
    }
    return counts;
  }

  // Fallback if SQL migration 20261212000000 is not yet applied: head-only exact count per business
  const results = await Promise.all(
    uniqueIds.map(async (id) => {
      const { count, error } = await admin
        .from("members")
        .select("id", { count: "exact", head: true })
        .eq("business_id", id)
        .neq("lifecycle_status", "archived");
      return { id, count: error ? null : Number(count ?? 0) };
    })
  );

  for (const r of results) {
    if (r.count !== null) counts.set(r.id, r.count);
  }
  return counts;
}

export interface CapacityBusinessInput {
  id: string;
  subscription_plan?: string | null;
  member_limit_override?: number | null;
}

function resolveCapacityMapFromRows(params: {
  businesses: CapacityBusinessInput[];
  countsMap: Map<string, number>;
  plans: Array<{ id: string; name: string; max_members: number | null; is_active?: boolean }>;
  subscriptions: Array<{ business_id: string; saas_plan_id: string; status?: string }>;
}): Map<string, MemberCapacitySummary> {
  const map = new Map<string, MemberCapacitySummary>();
  const planById = new Map<string, { max_members: number | null }>();
  const planByName = new Map<string, { max_members: number | null }>();
  for (const p of params.plans) {
    const normalized = { max_members: normalizePlanMaxMembers(p.max_members) };
    planById.set(String(p.id), normalized);
    const key = String(p.name || "").trim().toLowerCase();
    if (key && (!planByName.has(key) || p.is_active !== false)) {
      planByName.set(key, normalized);
    }
  }

  // Prefer non-renewed subscription, falling back to latest subscription row
  const activeSubByBiz = new Map<string, { saas_plan_id: string }>();
  const latestSubByBiz = new Map<string, { saas_plan_id: string }>();
  for (const row of params.subscriptions) {
    const bizId = String(row.business_id);
    if (!latestSubByBiz.has(bizId)) {
      latestSubByBiz.set(bizId, { saas_plan_id: String(row.saas_plan_id) });
    }
    if (row.status !== "renewed" && !activeSubByBiz.has(bizId)) {
      activeSubByBiz.set(bizId, { saas_plan_id: String(row.saas_plan_id) });
    }
  }

  for (const b of params.businesses) {
    const count = params.countsMap.has(b.id) ? (params.countsMap.get(b.id) ?? 0) : null;
    const sub = activeSubByBiz.get(b.id) ?? latestSubByBiz.get(b.id);
    const planFromSub = sub ? planById.get(sub.saas_plan_id) : undefined;
    const planByNameKey = String(b.subscription_plan || "").trim().toLowerCase();
    const matchedPlan =
      (planByNameKey ? planByName.get(planByNameKey) : undefined) ?? planFromSub;

    map.set(
      b.id,
      buildMemberCapacitySummary({
        memberCount: count,
        overrideLimit: parsePositiveCapacityInt(b.member_limit_override),
        planMaxMembers: matchedPlan ? matchedPlan.max_members : null,
        unavailable: count === null,
      })
    );
  }
  return map;
}

/**
 * Single source of truth for resolving member count & effective capacity across
 * Super Admin Businesses list, Business Details, Add/Edit Business,
 * Business Admin Dashboard, and backend member creation enforcement.
 */
export async function getBusinessesCapacityMap(
  businesses: CapacityBusinessInput[]
): Promise<Map<string, MemberCapacitySummary>> {
  const map = new Map<string, MemberCapacitySummary>();
  if (businesses.length === 0) return map;

  const ids = businesses.map((b) => b.id);

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      for (const b of businesses) {
        map.set(b.id, buildMemberCapacitySummary({ memberCount: null, unavailable: true }));
      }
      return map;
    }

    const [countsMap, subs, plans] = await Promise.all([
      getBusinessMemberCountsMap(ids),
      prisma.saasSubscription.findMany({
        where: { businessId: { in: ids } },
        select: { businessId: true, saasPlanId: true, status: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.saasPlan.findMany({
        select: { id: true, name: true, maxMembers: true, isActive: true },
      }),
    ]);

    return resolveCapacityMapFromRows({
      businesses,
      countsMap,
      plans: plans.map((p) => ({
        id: p.id,
        name: p.name,
        max_members: p.maxMembers,
        is_active: p.isActive,
      })),
      subscriptions: subs.map((s) => ({
        business_id: s.businessId,
        saas_plan_id: s.saasPlanId,
        status: s.status,
      })),
    });
  }

  const admin = createSupabaseAdminClient();

  if (!admin) {
    if (!allowLocalFallback()) {
      for (const b of businesses) {
        map.set(b.id, buildMemberCapacitySummary({ memberCount: null, unavailable: true }));
      }
      return map;
    }
    const localMeta = readLocalAdminPlansAndBusinesses();
    const planByName = new Map(
      localMeta.plans.map((p) => [p.name.trim().toLowerCase(), p])
    );
    for (const b of businesses) {
      const storedBiz = localMeta.businesses.get(b.id);
      const planName = (b.subscription_plan ?? storedBiz?.subscription_plan ?? "").trim().toLowerCase();
      const matchedPlan = planByName.get(planName);
      const overrideLimit = parsePositiveCapacityInt(
        b.member_limit_override !== undefined
          ? b.member_limit_override
          : storedBiz?.member_limit_override
      );
      const count = countLocalBusinessMembers(b.id);
      map.set(
        b.id,
        buildMemberCapacitySummary({
          memberCount: count,
          overrideLimit,
          planMaxMembers: matchedPlan ? matchedPlan.max_members : null,
        })
      );
    }
    return map;
  }

  const [countsMap, subsResult, plansResult] = await Promise.all([
    getBusinessMemberCountsMap(ids),
    admin
      .from("saas_subscriptions")
      .select("business_id,saas_plan_id,status,created_at")
      .in("business_id", ids)
      .order("created_at", { ascending: false }),
    admin.from("saas_plans").select("id,name,max_members,is_active"),
  ]);

  return resolveCapacityMapFromRows({
    businesses,
    countsMap,
    plans: (plansResult.data ?? []) as Array<{
      id: string;
      name: string;
      max_members: number | null;
      is_active?: boolean;
    }>,
    subscriptions: (subsResult.data ?? []) as Array<{
      business_id: string;
      saas_plan_id: string;
      status?: string;
    }>,
  });
}

export async function getSingleBusinessCapacitySummary(
  businessId: string,
  hint?: {
    subscription_plan?: string | null;
    member_limit_override?: number | null;
  }
): Promise<MemberCapacitySummary> {
  let planName = hint?.subscription_plan ?? null;
  let overrideLimit = hint?.member_limit_override;

  if (isMysqlConfigured() && (planName === null || overrideLimit === undefined)) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
    }
    const row = await prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, subscriptionPlan: true, memberLimitOverride: true },
    });
    if (!row) {
      return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
    }
    planName = row.subscriptionPlan;
    overrideLimit = parsePositiveCapacityInt(row.memberLimitOverride);
  } else {
    const admin = createSupabaseAdminClient();
    if (admin && (planName === null || overrideLimit === undefined)) {
      const { data, error } = await admin
        .from("businesses")
        .select("id,subscription_plan,member_limit_override")
        .eq("id", businessId)
        .maybeSingle();

      if (error) {
        // If column member_limit_override doesn't exist yet (pre-migration), retry without it
        const retry = await admin
          .from("businesses")
          .select("id,subscription_plan")
          .eq("id", businessId)
          .maybeSingle();
        if (retry.error || !retry.data) {
          return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
        }
        planName = retry.data.subscription_plan;
        overrideLimit = null;
      } else if (!data) {
        return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
      } else {
        planName = data.subscription_plan;
        overrideLimit = parsePositiveCapacityInt(data.member_limit_override);
      }
    }
  }

  const map = await getBusinessesCapacityMap([
    {
      id: businessId,
      subscription_plan: planName,
      member_limit_override: overrideLimit,
    },
  ]);

  return (
    map.get(businessId) ??
    buildMemberCapacitySummary({ memberCount: null, unavailable: true })
  );
}
