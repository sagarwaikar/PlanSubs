"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { store } from "./data-store";
import { useBusinessScope } from "./business-scope";
import { getBusinessLocalDateString } from "@/lib/attendance-utils";
import { resolveCurrentMembershipStatus } from "@/lib/membership-grace-period";
import type {
  ActivityLog,
  BusinessMemberSnapshot,
  Lead,
  Member,
  MemberCapacitySummary,
  MemberFollowup,
  MemberPayment,
  Membership,
  MembershipPause,
  MembershipPlan,
  MessageTemplate,
} from "@/types";

type MemberDataMode = "loading" | "database" | "local" | "error";
const SNAPSHOT_CACHE_TTL_MS = 15_000;
const memberSnapshotRequests = new Map<
  string,
  Promise<{ mode: "database" | "local"; capacity: MemberCapacitySummary | null }>
>();
const memberSnapshotCache = new Map<
  string,
  { mode: "database" | "local"; capacity: MemberCapacitySummary | null; fetchedAt: number }
>();

export function invalidateMemberSnapshotCache(businessId?: string) {
  if (businessId) {
    memberSnapshotCache.delete(businessId);
  } else {
    memberSnapshotCache.clear();
  }
}

function isMemberCapacitySummary(value: unknown): value is MemberCapacitySummary {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.is_unlimited === "boolean" &&
    typeof record.status === "string" &&
    typeof record.can_add_members === "boolean"
  );
}

async function syncMemberSnapshot(
  businessId: string,
  force = false
): Promise<{ mode: "database" | "local"; capacity: MemberCapacitySummary | null }> {
  if (force) {
    memberSnapshotCache.delete(businessId);
  } else {
    const cached = memberSnapshotCache.get(businessId);
    if (cached && Date.now() - cached.fetchedAt < SNAPSHOT_CACHE_TTL_MS) {
      return { mode: cached.mode, capacity: cached.capacity };
    }
  }

  const pending = force ? undefined : memberSnapshotRequests.get(businessId);
  if (pending) return pending;

  const request = (async () => {
    const response = await fetch("/api/business/members", { cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as {
      mode?: unknown;
      error?: unknown;
      members?: unknown;
      memberships?: unknown;
      membershipPauses?: unknown;
      payments?: unknown;
      plans?: unknown;
      memberFollowups?: unknown;
      logs?: unknown;
      templates?: unknown;
      capacity?: unknown;
    };
    if (!response.ok) {
      throw new Error(typeof data.error === "string" ? data.error : "Could not load member records.");
    }
    const capacity = isMemberCapacitySummary(data.capacity) ? data.capacity : null;
    if (data.mode === "local") {
      memberSnapshotCache.set(businessId, { mode: "local", capacity, fetchedAt: Date.now() });
      return { mode: "local" as const, capacity };
    }
    if (
      data.mode !== "database" ||
      !Array.isArray(data.members) ||
      !Array.isArray(data.memberships) ||
      !Array.isArray(data.membershipPauses) ||
      !Array.isArray(data.payments) ||
      !Array.isArray(data.plans) ||
      !Array.isArray(data.memberFollowups) ||
      !Array.isArray(data.logs)
    ) {
      throw new Error("Member data response was incomplete.");
    }

    const snapshot: BusinessMemberSnapshot = {
      members: data.members as Member[],
      memberships: data.memberships as Membership[],
      membershipPauses: data.membershipPauses as MembershipPause[],
      payments: data.payments as MemberPayment[],
      plans: data.plans as MembershipPlan[],
      memberFollowups: data.memberFollowups as MemberFollowup[],
      logs: data.logs as ActivityLog[],
      templates: Array.isArray(data.templates) ? (data.templates as MessageTemplate[]) : undefined,
      capacity: capacity ?? undefined,
    };
    store.replaceBusinessMemberSnapshot(businessId, snapshot);
    memberSnapshotCache.set(businessId, { mode: "database", capacity, fetchedAt: Date.now() });
    return { mode: "database" as const, capacity };
  })();

  memberSnapshotRequests.set(businessId, request);
  try {
    return await request;
  } finally {
    if (memberSnapshotRequests.get(businessId) === request) {
      memberSnapshotRequests.delete(businessId);
    }
  }
}

async function requestMemberApi(path: string, body: Record<string, unknown>, method = "POST") {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as {
    mode?: unknown;
    error?: unknown;
    memberId?: unknown;
    paymentId?: unknown;
    payment?: unknown;
    followupId?: unknown;
    capacity?: unknown;
  };
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "Could not save member changes.");
  }
  if (data.mode !== "database" && data.mode !== "local") {
    throw new Error("Member service returned an invalid save status.");
  }
  memberSnapshotCache.clear();
  return data;
}

function isMemberPayment(value: unknown): value is MemberPayment {
  if (!value || typeof value !== "object") return false;
  const payment = value as Record<string, unknown>;
  return (
    typeof payment.id === "string" &&
    typeof payment.business_id === "string" &&
    typeof payment.membership_id === "string" &&
    typeof payment.member_id === "string" &&
    typeof payment.amount === "number" &&
    ["cash", "upi", "manual", "other", "razorpay"].includes(String(payment.payment_mode)) &&
    ["paid", "partial", "refunded"].includes(String(payment.status)) &&
    typeof payment.paid_at === "string"
  );
}

const subscribeStore = (listener: () => void) => store.subscribe(listener);
const getClientSnapshot = () => store.getState();
const getServerSnapshot = () => store.getServerSnapshot();

export function useDataStore() {
  const state = useSyncExternalStore(subscribeStore, getClientSnapshot, getServerSnapshot);
  const [memberSync, setMemberSync] = useState<{
    businessId: string;
    mode: MemberDataMode;
    error: string;
    capacity: MemberCapacitySummary | null;
  }>({ businessId: "", mode: "loading", error: "", capacity: null });
  const businessScope = useBusinessScope();
  const currentBusinessId = businessScope?.businessId ?? state.currentBusinessId;

  useEffect(() => {
    // Load browser-persisted state only after hydration so server and client
    // render the same initial HTML across streamed Suspense boundaries.
    store.hydrateFromStorage();
  }, []);

  useEffect(() => {
    if (businessScope?.businessId) store.setAuthenticatedBusinessId(businessScope.businessId);
  }, [businessScope?.businessId]);

  useEffect(() => {
    const scopedBusinessId = businessScope?.businessId;
    if (!scopedBusinessId) return;
    let active = true;
    syncMemberSnapshot(scopedBusinessId)
      .then((res) => {
        if (active) setMemberSync({ businessId: scopedBusinessId, mode: res.mode, error: "", capacity: res.capacity });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMemberSync({
          businessId: scopedBusinessId,
          mode: "error",
          error: error instanceof Error ? error.message : "Could not load member records.",
          capacity: null,
        });
      });
    return () => {
      active = false;
    };
  }, [businessScope?.businessId]);

  const refreshBusinessMemberData = async () => {
    try {
      const res = await syncMemberSnapshot(currentBusinessId, true);
      setMemberSync({ businessId: currentBusinessId, mode: res.mode, error: "", capacity: res.capacity });
      return res.mode;
    } catch (error) {
      setMemberSync({
        businessId: currentBusinessId,
        mode: "error",
        error: error instanceof Error ? error.message : "Could not load member records.",
        capacity: null,
      });
      throw error;
    }
  };
  const notifyBellRefresh = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("memsubs:notifications-refresh"));
    }
  };

  const refreshAfterMemberMutation = async () => {
    try {
      await refreshBusinessMemberData();
    } catch (error) {
      setMemberSync({
        businessId: currentBusinessId,
        mode: "error",
        error: `Saved successfully, but the latest member records could not be refreshed: ${
          error instanceof Error ? error.message : "Unknown error."
        }`,
        capacity: null,
      });
    } finally {
      notifyBellRefresh();
    }
  };

  const storedBusiness = state.businesses.find((b) => b.id === currentBusinessId);
  const currentBusiness = businessScope?.business
    ? {
        ...businessScope.business,
        ...(storedBusiness
          ? {
              name: storedBusiness.name || businessScope.business.name,
              category: storedBusiness.category || businessScope.business.category,
              phone: storedBusiness.phone || businessScope.business.phone,
              address: storedBusiness.address || businessScope.business.address,
              business_description:
                storedBusiness.business_description ?? businessScope.business.business_description,
              logo_url: storedBusiness.logo_url ?? businessScope.business.logo_url,
              brand_theme: storedBusiness.brand_theme ?? businessScope.business.brand_theme,
              upi_id: storedBusiness.upi_id || businessScope.business.upi_id,
              upi_name: storedBusiness.upi_name || businessScope.business.upi_name,
              upi_qr_url: storedBusiness.upi_qr_url || businessScope.business.upi_qr_url,
              payment_options: storedBusiness.payment_options ?? businessScope.business.payment_options,
              attendance_latitude:
                storedBusiness.attendance_latitude !== undefined
                  ? storedBusiness.attendance_latitude
                  : businessScope.business.attendance_latitude,
              attendance_longitude:
                storedBusiness.attendance_longitude !== undefined
                  ? storedBusiness.attendance_longitude
                  : businessScope.business.attendance_longitude,
              attendance_location_accuracy_m:
                storedBusiness.attendance_location_accuracy_m !== undefined
                  ? storedBusiness.attendance_location_accuracy_m
                  : businessScope.business.attendance_location_accuracy_m,
              attendance_location_updated_at:
                storedBusiness.attendance_location_updated_at !== undefined
                  ? storedBusiness.attendance_location_updated_at
                  : businessScope.business.attendance_location_updated_at,
              attendance_location_address:
                storedBusiness.attendance_location_address !== undefined
                  ? storedBusiness.attendance_location_address
                  : businessScope.business.attendance_location_address,
              timezone: storedBusiness.timezone ?? businessScope.business.timezone ?? "Asia/Kolkata",
              // Attendance feature flags are controlled exclusively by Super Admin on the server
              attendance_enabled: businessScope.business.attendance_enabled !== false,
              qr_attendance_enabled: Boolean(businessScope.business.qr_attendance_enabled),
              manual_attendance_enabled: businessScope.business.manual_attendance_enabled !== false,
              attendance_qr_token: businessScope.business.attendance_qr_token || "",
              membership_pause_enabled: businessScope.business.membership_pause_enabled === true,
              membership_pause_settings:
                storedBusiness.membership_pause_settings ??
                businessScope.business.membership_pause_settings,
              grace_period_enabled: businessScope.business.grace_period_enabled === true,
              grace_period_enabled_at: businessScope.business.grace_period_enabled_at ?? null,
              grace_period_days:
                storedBusiness.grace_period_days ??
                businessScope.business.grace_period_days ??
                3,
            }
          : {
              timezone: businessScope.business.timezone ?? "Asia/Kolkata",
              attendance_enabled: businessScope.business.attendance_enabled ?? true,
              qr_attendance_enabled: Boolean(businessScope.business.qr_attendance_enabled),
              manual_attendance_enabled: businessScope.business.manual_attendance_enabled !== false,
              attendance_qr_token: businessScope.business.attendance_qr_token || "",
              membership_pause_enabled: businessScope.business.membership_pause_enabled === true,
              membership_pause_settings: businessScope.business.membership_pause_settings,
              grace_period_enabled: businessScope.business.grace_period_enabled === true,
              grace_period_enabled_at: businessScope.business.grace_period_enabled_at ?? null,
              grace_period_days: businessScope.business.grace_period_days ?? 3,
            }),
      }
    : storedBusiness;

  const scopedState = businessScope
    ? {
        ...state,
        currentBusinessId,
        businesses: currentBusiness ? [currentBusiness] : [businessScope.business],
        membershipPlans: state.membershipPlans.filter((item) => item.business_id === currentBusinessId),
        members: state.members.filter((item) => item.business_id === currentBusinessId),
        memberships: state.memberships.filter((item) => item.business_id === currentBusinessId),
        membershipPauses: state.membershipPauses.filter(
          (item) => item.business_id === currentBusinessId
        ),
        memberFollowups: state.memberFollowups.filter((item) => item.business_id === currentBusinessId),
        payments: state.payments.filter((item) => item.business_id === currentBusinessId),
        leads: state.leads.filter((item) => item.business_id === currentBusinessId),
        templates: state.templates.filter((item) => item.business_id === currentBusinessId),
        logs: state.logs.filter((item) => item.business_id === currentBusinessId),
      }
    : state;

  // Business-scoped members, memberships, followups, payments, leads, plans, templates, logs
  const businessToday = getBusinessLocalDateString(
    new Date(),
    currentBusiness?.timezone || "Asia/Kolkata"
  );
  const businessMembers = scopedState.members
    .filter((m) => m.business_id === currentBusinessId)
    .map((member) => ({
      ...member,
      status: resolveCurrentMembershipStatus({
        memberStatus: member.status,
        membership: member.current_membership,
        today: businessToday,
        gracePeriodEnabled: currentBusiness?.grace_period_enabled === true,
        gracePeriodEnabledAt: currentBusiness?.grace_period_enabled_at,
      }),
    }));
  const businessMemberships = scopedState.memberships.filter((ms) => ms.business_id === currentBusinessId);
  const businessMembershipPauses = scopedState.membershipPauses.filter(
    (pause) => pause.business_id === currentBusinessId
  );
  const businessFollowups = scopedState.memberFollowups.filter((f) => f.business_id === currentBusinessId);
  const businessPayments = scopedState.payments.filter((p) => p.business_id === currentBusinessId);
  const businessLeads = scopedState.leads.filter((l) => l.business_id === currentBusinessId);
  const businessPlans = scopedState.membershipPlans.filter((p) => p.business_id === currentBusinessId);
  const businessTemplates = scopedState.templates.filter((p) => p.business_id === currentBusinessId);
  const businessLogs = scopedState.logs.filter((p) => p.business_id === currentBusinessId);
  const memberDataMode: MemberDataMode =
    memberSync.businessId === currentBusinessId ? memberSync.mode : "loading";
  const memberDataError =
    memberSync.businessId === currentBusinessId ? memberSync.error : "";
  const memberCapacity: MemberCapacitySummary | null =
    memberSync.businessId === currentBusinessId && memberSync.capacity
      ? memberSync.capacity
      : (currentBusiness?.member_capacity ?? null);

  const addMember = async (params: Parameters<typeof store.addMember>[0]) => {
    const data = await requestMemberApi("/api/business/members", {
      full_name: params.fullName,
      phone: params.phone,
      email: params.email,
      gender: params.gender,
      date_of_birth: params.dateOfBirth || "",
      blood_group: params.bloodGroup,
      address: params.address,
      city: params.city,
      emergency_contact_name: params.emergencyContactName,
      emergency_contact_phone: params.emergencyContactPhone,
      planId: params.planId,
      paidAmount: params.paidAmount,
      paymentMode: params.paymentMode,
      discount: params.discount || 0,
      notes: params.notes,
      timezone: currentBusiness?.timezone,
    });
    if (data.mode === "local") {
      const created = store.addMember({
        ...params,
        id: typeof data.memberId === "string" ? data.memberId : undefined,
        gracePeriodConfig: {
          enabled: currentBusiness?.grace_period_enabled === true,
          days: currentBusiness?.grace_period_days ?? 3,
        },
      });
      await refreshAfterMemberMutation();
      return created.id;
    }
    await refreshAfterMemberMutation();
    if (typeof data.memberId !== "string") {
      throw new Error("Member was saved, but the server did not return its ID.");
    }
    return data.memberId;
  };

  const updateMemberDetails = async (
    memberId: string,
    updates: Parameters<typeof store.updateMemberDetails>[1]
  ) => {
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(memberId)}`,
      { ...updates, timezone: currentBusiness?.timezone },
      "PATCH"
    );
    if (data.mode === "local") return store.updateMemberDetails(memberId, updates);
    await refreshAfterMemberMutation();
    return store.getState().members.find((member) => member.id === memberId);
  };

  const archiveMember = async (memberId: string, reason?: string) => {
    const data = await requestMemberApi(`/api/business/members/${encodeURIComponent(memberId)}/archive`, { reason: reason || "Archived by business admin" });
    if (data.mode === "local") store.archiveMember(memberId);
    await refreshAfterMemberMutation();
  };

  const restoreMember = async (memberId: string) => {
    const data = await requestMemberApi(`/api/business/members/${encodeURIComponent(memberId)}/restore`, {});
    if (data.mode === "local") store.restoreMember(memberId);
    await refreshAfterMemberMutation();
  };

  const renewMembership = async (params: Parameters<typeof store.renewMembership>[0]) => {
    const operation = params.actionType || "renewal";
    const member = businessMembers.find((item) => item.id === params.memberId);
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(params.memberId)}/operations`,
      { ...params, memberName: member?.full_name, operation }
    );
    if (data.mode === "local") {
      const renewed = store.renewMembership({
        ...params,
        gracePeriodConfig: {
          enabled: currentBusiness?.grace_period_enabled === true,
          days: currentBusiness?.grace_period_days ?? 3,
        },
      });
      notifyBellRefresh();
      return renewed;
    }
    await refreshAfterMemberMutation();
    return store.getState().memberships.find(
      (membership) => membership.member_id === params.memberId && membership.action_type === operation
    );
  };

  const pauseMembership = async (params: {
    memberId: string;
    membershipId: string;
    pauseStartDate: string;
    expectedResumeDate?: string;
    reason?: string;
  }) => {
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(params.memberId)}/pause`,
      {
        operation: "pause",
        membershipId: params.membershipId,
        pauseStartDate: params.pauseStartDate,
        expectedResumeDate: params.expectedResumeDate,
        reason: params.reason,
      }
    );
    if (data.mode === "local") {
      if (currentBusiness) {
        store.updateBusinessSettings(currentBusinessId, {
          membership_pause_enabled: currentBusiness.membership_pause_enabled === true,
          membership_pause_settings: currentBusiness.membership_pause_settings,
        });
      }
      return store.pauseMembership({ ...params, pausedByName: "Business Admin" });
    }
    await refreshAfterMemberMutation();
  };

  const resumeMembership = async (params: {
    memberId: string;
    membershipId: string;
    resumeDate: string;
  }) => {
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(params.memberId)}/pause`,
      {
        operation: "resume",
        membershipId: params.membershipId,
        resumeDate: params.resumeDate,
      }
    );
    if (data.mode === "local") {
      return store.resumeMembership({ ...params, resumedByName: "Business Admin" });
    }
    await refreshAfterMemberMutation();
  };

  const recordPayment = async (params: Parameters<typeof store.recordPayment>[0]) => {
    const member = businessMembers.find((item) =>
      businessMemberships.some((membership) => membership.id === params.membershipId && membership.member_id === item.id)
    );
    if (!member) throw new Error("Member for this membership could not be found.");
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(member.id)}/operations`,
      { ...params, memberName: member.full_name, operation: "record_payment" }
    );
    if (data.mode === "local") {
      const recorded = store.recordPayment(params);
      notifyBellRefresh();
      return recorded;
    }
    await refreshAfterMemberMutation();
    const savedPayment = store.getState().payments.find((payment) => payment.id === data.paymentId);
    if (savedPayment) return savedPayment;
    if (isMemberPayment(data.payment)) {
      return {
        ...data.payment,
        member_name: member.full_name,
        plan_name: businessMemberships.find((item) => item.id === params.membershipId)?.plan_name,
      };
    }
    return undefined;
  };

  const addMemberFollowup = async (params: Parameters<typeof store.addMemberFollowup>[0]) => {
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(params.memberId)}/operations`,
      { ...params, operation: "add_followup" }
    );
    if (data.mode === "local") return store.addMemberFollowup(params);
    await refreshAfterMemberMutation();
    return store.getState().memberFollowups.find((followup) => followup.id === data.followupId);
  };

  const toggleMemberFollowupStatus = async (id: string) => {
    const followup = businessFollowups.find((item) => item.id === id);
    if (!followup) throw new Error("Follow-up not found.");
    const data = await requestMemberApi(
      `/api/business/members/${encodeURIComponent(followup.member_id)}/operations`,
      { operation: "toggle_followup", followupId: id }
    );
    if (data.mode === "local") return store.toggleMemberFollowupStatus(id);
    await refreshAfterMemberMutation();
  };

  return {
    state: scopedState,
    currentBusiness,
    businessMembers,
    businessMemberships,
    businessMembershipPauses,
    businessFollowups,
    businessPayments,
    businessLeads,
    businessPlans,
    businessTemplates,
    businessLogs,
    memberDataMode,
    memberDataError,
    memberCapacity,
    refreshBusinessMemberData,
    // Store action wrappers
    addMember,
    updateMemberDetails,
    archiveMember,
    restoreMember,
    renewMembership,
    pauseMembership,
    resumeMembership,
    recordPayment,
    addMemberFollowup,
    toggleMemberFollowupStatus,
    logActivity: (log: Parameters<typeof store.logActivity>[0]) => {
      store.logActivity(log, true);
    },
    addLead: async (params: Parameters<typeof store.addLead>[0]) => {
      if (memberDataMode === "local") {
        return store.addLead(params);
      }
      const response = await fetch("/api/business/public-enquiry/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = (await response.json().catch(() => ({}))) as { mode?: unknown; lead?: unknown };
      if (data.mode === "local") {
        return store.addLead(params);
      }
      if (response.ok && data.lead && typeof data.lead === "object") {
        store.prependLeadFromServer(data.lead as Lead);
      }
      return data.lead as Lead | undefined;
    },
    updateLeadStatus: (id: string, status: Parameters<typeof store.updateLeadStatus>[1], notes?: string) =>
      store.updateLeadStatus(id, status, notes),
    updateLead: (id: string, updates: Parameters<typeof store.updateLead>[1]) =>
      store.updateLead(id, updates),
    convertLeadToMember: async (id: string, params: Parameters<typeof store.convertLeadToMember>[1]) => {
      if (memberDataMode !== "database" && memberDataMode !== "local") {
        throw new Error(memberDataError || "Member records are still loading. Please try again.");
      }
      const data = await requestMemberApi(
        `/api/business/public-enquiry/leads/${encodeURIComponent(id)}/convert`,
        {
          full_name: params.fullName,
          phone: params.phone,
          email: params.email,
          gender: params.gender,
          planId: params.planId,
          paidAmount: params.paidAmount,
          paymentMode: params.paymentMode,
          discount: params.discount || 0,
          notes: params.notes,
        }
      );
      if (data.mode === "local") {
        const created = store.convertLeadToMember(id, {
          ...params,
          id: typeof data.memberId === "string" ? data.memberId : undefined,
        });
        await refreshAfterMemberMutation();
        return created.id;
      }
      await refreshAfterMemberMutation();
      const memberId = typeof data.memberId === "string" ? data.memberId : "";
      if (!memberId) throw new Error("Member was created, but the server did not return its ID.");
      return memberId;
    },
    applyImportedMembers: (params: Parameters<typeof store.applyImportedMembers>[0]) => {
      const result = store.applyImportedMembers(params);
      void refreshAfterMemberMutation();
      return result;
    },
    applyImportedLeads: (params: Parameters<typeof store.applyImportedLeads>[0]) =>
      store.applyImportedLeads(params),
    applyImportedHistoricalPayments: (
      params: Parameters<typeof store.applyImportedHistoricalPayments>[0]
    ) => store.applyImportedHistoricalPayments(params),
    updateBusinessSettings: (id: string, updates: Parameters<typeof store.updateBusinessSettings>[1]) =>
      store.updateBusinessSettings(id, updates),
    addMembershipPlan: async (plan: Parameters<typeof store.addMembershipPlan>[0]) => {
      if (memberDataMode === "local") {
        store.addMembershipPlan(plan);
        return;
      }
      const data = await requestMemberApi(
        "/api/business/plans",
        plan as unknown as Record<string, unknown>,
        "POST"
      );
      if (data.mode === "local") {
        store.addMembershipPlan(plan);
        return;
      }
      await refreshAfterMemberMutation();
    },
    updateMembershipPlan: async (
      id: string,
      updates: Parameters<typeof store.updateMembershipPlan>[1]
    ) => {
      if (memberDataMode === "local") {
        store.updateMembershipPlan(id, updates);
        return;
      }
      const data = await requestMemberApi(
        "/api/business/plans",
        { id, ...(updates as Record<string, unknown>) },
        "PATCH"
      );
      if (data.mode === "local") {
        store.updateMembershipPlan(id, updates);
        return;
      }
      await refreshAfterMemberMutation();
    },
    addSaaSPlan: (plan: Parameters<typeof store.addSaaSPlan>[0]) => store.addSaaSPlan(plan),
    updateSaaSPlan: (id: string, updates: Parameters<typeof store.updateSaaSPlan>[1]) =>
      store.updateSaaSPlan(id, updates),
    updateTemplate: async (id: string, content: string) => {
      store.updateTemplate(id, content);
      if (memberDataMode === "local") return;
      const target = businessTemplates.find((t) => t.id === id);
      await requestMemberApi(
        "/api/business/templates",
        {
          id,
          template_key: target?.template_key,
          title: target?.title,
          content,
        },
        "PATCH"
      );
      await refreshAfterMemberMutation();
    },
    resetToDefaults: () => store.resetToDefaults(),
    // Super admin actions
    addBusiness: (params: Parameters<typeof store.addBusiness>[0]) => store.addBusiness(params),
    toggleBusinessStatus: (id: string, status: Parameters<typeof store.toggleBusinessStatus>[1]) =>
      store.toggleBusinessStatus(id, status),
    recordSaaSPayment: (params: Parameters<typeof store.recordSaaSPayment>[0]) =>
      store.recordSaaSPayment(params),
  };
}
