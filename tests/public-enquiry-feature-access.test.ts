import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mockBusinesses = new Map<
  string,
  {
    id: string;
    name: string;
    category: string;
    businessDescription: string;
    logoUrl: string;
    instagramUrl: string;
    facebookUrl: string;
    googleBusinessUrl: string;
    brandTheme: null;
    phone: string;
    publicPhoneEnabled: boolean;
    publicEnquiryEnabled: boolean;
    publicEnquiryOptions: string[];
    publicEnquirySlug: string;
    leadsManagementEnabled: boolean;
    publicEnquiryFeatureEnabled: boolean;
    accountStatus: string;
    accountLifecycleStatus: string;
    status: string;
  }
>();

const mockLeads: Array<{
  id: string;
  businessId: string;
  fullName: string;
  phone: string;
  phoneDigits: string;
  email: string | null;
  source: string;
  status: string;
  interestedService: string | null;
  latestEnquiryAt: Date;
  notes: string | null;
}> = [];

const mockSubmissions: Array<{
  id: string;
  businessId: string;
  leadId: string;
  fullName: string;
  phone: string;
  email: string | null;
  interestedService: string | null;
  message: string | null;
  consentAt: Date;
  submittedAt: Date;
}> = [];

const mockPrisma = {
  business: {
    findUnique: vi.fn(async ({ where }: { where: { publicEnquirySlug?: string; id?: string } }) => {
      if (where.publicEnquirySlug) {
        return (
          Array.from(mockBusinesses.values()).find(
            (b) => b.publicEnquirySlug === where.publicEnquirySlug
          ) ?? null
        );
      }
      if (where.id) return mockBusinesses.get(where.id) ?? null;
      return null;
    }),
  },
  membershipPlan: {
    findMany: vi.fn(async () => []),
  },
  lead: {
    findFirst: vi.fn(async ({ where }: { where: { businessId: string; OR?: Array<{ phoneDigits?: string; phone?: string }> } }) => {
      return (
        mockLeads.find(
          (l) =>
            l.businessId === where.businessId &&
            (where.OR ?? []).some(
              (cond) =>
                (cond.phoneDigits && l.phoneDigits === cond.phoneDigits) ||
                (cond.phone && l.phone === cond.phone)
            )
        ) ?? null
      );
    }),
    findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
      mockLeads.filter((l) => l.businessId === where.businessId)
    ),
    create: vi.fn(async ({ data }: { data: (typeof mockLeads)[number] }) => {
      mockLeads.push(data);
      return data;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<(typeof mockLeads)[number]> }) => {
      const lead = mockLeads.find((l) => l.id === where.id);
      if (lead) Object.assign(lead, data);
      return lead;
    }),
  },
  publicEnquirySubmission: {
    findFirst: vi.fn(async () => null),
    create: vi.fn(async ({ data }: { data: (typeof mockSubmissions)[number] }) => {
      mockSubmissions.push(data);
      return data;
    }),
    count: vi.fn(async ({ where }: { where: { businessId: string } }) =>
      mockSubmissions.filter((s) => s.businessId === where.businessId).length
    ),
  },
  $transaction: vi.fn(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma)),
};

let mockAuthBusiness: {
  id: string;
  leads_management_enabled: boolean;
  public_enquiry_feature_enabled: boolean;
  name: string;
} = {
  id: "biz-a",
  leads_management_enabled: false,
  public_enquiry_feature_enabled: true,
  name: "Business A",
};

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: () => true,
  getPrismaClient: () => mockPrisma,
}));

vi.mock("@/lib/rate-limit-server", () => ({
  consumeMysqlRateLimit: vi.fn(async () => true),
}));

vi.mock("@/lib/notifications-server", () => ({
  emitBusinessNewLeadNotification: vi.fn(async () => undefined),
  emitBusinessPaymentRecordedNotification: vi.fn(async () => undefined),
  invalidateNotificationSyncCache: vi.fn(() => undefined),
}));

vi.mock("@/lib/supabase/auth", () => ({
  requireApiRole: vi.fn(async () => ({
    response: null,
    context: {
      userId: "user-biz-a",
      businessId: mockAuthBusiness.id,
      email: "admin@biza.test",
      fullName: "Biz A Admin",
      role: "business_admin",
      business: mockAuthBusiness,
    },
  })),
}));

vi.mock("@/lib/security", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security")>();
  return {
    ...actual,
    verifySameOriginRequest: vi.fn(() => ({ ok: true })),
  };
});

describe("Public Enquiry Form feature access (leads_management_enabled)", () => {
  beforeEach(() => {
    mockBusinesses.clear();
    mockLeads.length = 0;
    mockSubmissions.length = 0;

    mockBusinesses.set("biz-a", {
      id: "biz-a",
      name: "Business A Gym",
      category: "gym",
      businessDescription: "Private gym description A",
      logoUrl: "https://example.com/logo-a.png",
      instagramUrl: "https://instagram.com/biza",
      facebookUrl: "https://facebook.com/biza",
      googleBusinessUrl: "https://maps.google.com/?q=biza",
      brandTheme: null,
      phone: "+91 98765 00001",
      publicPhoneEnabled: true,
      publicEnquiryEnabled: true,
      publicEnquiryOptions: ["Monthly Plan", "Free Trial"],
      publicEnquirySlug: "business-a-gym",
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      accountStatus: "active",
      accountLifecycleStatus: "active",
      status: "active",
    });

    mockBusinesses.set("biz-b", {
      id: "biz-b",
      name: "Business B Studio",
      category: "yoga",
      businessDescription: "Yoga studio description B",
      logoUrl: "https://example.com/logo-b.png",
      instagramUrl: "https://instagram.com/bizb",
      facebookUrl: "",
      googleBusinessUrl: "",
      brandTheme: null,
      phone: "+91 98765 00002",
      publicPhoneEnabled: true,
      publicEnquiryEnabled: true,
      publicEnquiryOptions: ["Morning Batch"],
      publicEnquirySlug: "business-b-studio",
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      accountStatus: "active",
      accountLifecycleStatus: "active",
      status: "active",
    });

    mockAuthBusiness = {
      id: "biz-a",
      leads_management_enabled: false,
      public_enquiry_feature_enabled: true,
      name: "Business A Gym",
    };
  });

  it("blocks Business Admin API routes with 403 when leads_management_enabled is false", async () => {
    const configRoute = await import("@/app/api/business/public-enquiry/route");
    const leadsRoute = await import("@/app/api/business/public-enquiry/leads/route");
    const leadDetailRoute = await import("@/app/api/business/public-enquiry/leads/[id]/route");
    const convertRoute = await import(
      "@/app/api/business/public-enquiry/leads/[id]/convert/route"
    );

    const getConfigRes = await configRoute.GET(
      new NextRequest("http://localhost:3000/api/business/public-enquiry")
    );
    expect(getConfigRes.status).toBe(403);

    const patchConfigRes = await configRoute.PATCH(
      new NextRequest("http://localhost:3000/api/business/public-enquiry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_enquiry_enabled: true }),
      })
    );
    expect(patchConfigRes.status).toBe(403);

    const getLeadsRes = await leadsRoute.GET(
      new NextRequest("http://localhost:3000/api/business/public-enquiry/leads?all=1")
    );
    expect(getLeadsRes.status).toBe(403);

    const postLeadRes = await leadsRoute.POST(
      new NextRequest("http://localhost:3000/api/business/public-enquiry/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: "Test", phone: "9876543210" }),
      })
    );
    expect(postLeadRes.status).toBe(403);

    const patchLeadRes = await leadDetailRoute.PATCH(
      new NextRequest("http://localhost:3000/api/business/public-enquiry/leads/lead-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "follow_up" }),
      }),
      { params: Promise.resolve({ id: "lead-1" }) }
    );
    expect(patchLeadRes.status).toBe(403);

    const convertRes = await convertRoute.POST(
      new NextRequest("http://localhost:3000/api/business/public-enquiry/leads/lead-1/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: "Test", phone: "9876543210", planId: "p1" }),
      }),
      { params: Promise.resolve({ id: "lead-1" }) }
    );
    expect(convertRes.status).toBe(403);
  });

  it("enforces per-business toggle for public form read & submission and preserves data on re-enable", async () => {
    const { mysqlGetPublicBusinessBySlug, mysqlSubmitPublicEnquiryServer } = await import(
      "@/lib/mysql-leads-server"
    );

    // 1. Enabled: Business A accepts public enquiry and exposes configured fields
    const openA = await mysqlGetPublicBusinessBySlug("business-a-gym");
    expect(openA?.leads_management_enabled).toBe(true);
    expect(openA?.public_enquiry_options).toEqual(["Monthly Plan", "Free Trial"]);
    expect(openA?.phone).toBe("+91 98765 00001");

    const submitOk = await mysqlSubmitPublicEnquiryServer({
      slug: "business-a-gym",
      fullName: "Ravi Kumar",
      phone: "9876543210",
      interestedIn: "Free Trial",
      message: "Morning slot?",
      clientIp: "127.0.0.1",
    });
    expect(submitOk.ok).toBe(true);
    expect(mockLeads).toHaveLength(1);
    expect(mockSubmissions).toHaveLength(1);

    // 2. Super Admin disables Business A only
    const bizA = mockBusinesses.get("biz-a")!;
    bizA.leadsManagementEnabled = false;

    // Business A public profile redacts form details & phone, reports disabled
    const closedA = await mysqlGetPublicBusinessBySlug("business-a-gym");
    expect(closedA?.leads_management_enabled).toBe(false);
    expect(closedA?.public_enquiry_options).toEqual([]);
    expect(closedA?.phone).toBeNull();
    expect(closedA?.business_description).toBe("");
    expect(closedA?.logo_url).toBe("");

    // Business A submission is blocked server-side with 404
    const submitBlocked = await mysqlSubmitPublicEnquiryServer({
      slug: "business-a-gym",
      fullName: "Blocked Visitor",
      phone: "9876511111",
      clientIp: "127.0.0.1",
    });
    expect(submitBlocked).toEqual({
      ok: false,
      statusCode: 404,
      error: "This enquiry form is currently closed or unavailable.",
    });
    expect(mockLeads).toHaveLength(1);

    // 3. Tenant isolation: Business B remains completely unaffected
    const openB = await mysqlGetPublicBusinessBySlug("business-b-studio");
    expect(openB?.leads_management_enabled).toBe(true);
    expect(openB?.public_enquiry_options).toEqual(["Morning Batch"]);
    expect(openB?.phone).toBe("+91 98765 00002");

    const submitB = await mysqlSubmitPublicEnquiryServer({
      slug: "business-b-studio",
      fullName: "Priya Shah",
      phone: "9876522222",
      clientIp: "127.0.0.2",
    });
    expect(submitB.ok).toBe(true);
    expect(mockLeads).toHaveLength(2);

    // 4. Re-enable Business A: previous settings & enquiry data remain intact
    bizA.leadsManagementEnabled = true;
    const reopenedA = await mysqlGetPublicBusinessBySlug("business-a-gym");
    expect(reopenedA?.leads_management_enabled).toBe(true);
    expect(reopenedA?.public_enquiry_options).toEqual(["Monthly Plan", "Free Trial"]);
    expect(reopenedA?.business_description).toBe("Private gym description A");
    expect(mockLeads.filter((l) => l.businessId === "biz-a")).toHaveLength(1);
    expect(mockSubmissions.filter((s) => s.businessId === "biz-a")).toHaveLength(1);
  });

  it("enforces Super Admin public_enquiry_feature_enabled independently of Business Admin public_enquiry_enabled", async () => {
    const configRoute = await import("@/app/api/business/public-enquiry/route");
    const leadsRoute = await import("@/app/api/business/public-enquiry/leads/route");
    const { mysqlGetPublicBusinessBySlug, mysqlSubmitPublicEnquiryServer } = await import(
      "@/lib/mysql-leads-server"
    );

    const bizA = mockBusinesses.get("biz-a")!;
    bizA.leadsManagementEnabled = true;
    bizA.publicEnquiryFeatureEnabled = false;
    bizA.publicEnquiryEnabled = true; // Business Admin's own flag stays preserved

    mockAuthBusiness = {
      id: "biz-a",
      leads_management_enabled: true,
      public_enquiry_feature_enabled: false,
      name: "Business A Gym",
    };

    // Business Admin CANNOT read or PATCH Public Enquiry config (cannot override Super Admin)
    const getConfigRes = await configRoute.GET(
      new NextRequest("http://localhost:3000/api/business/public-enquiry")
    );
    expect(getConfigRes.status).toBe(403);

    const patchConfigRes = await configRoute.PATCH(
      new NextRequest("http://localhost:3000/api/business/public-enquiry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_enquiry_enabled: true }),
      })
    );
    expect(patchConfigRes.status).toBe(403);

    // Leads Management API still works because leads_management_enabled is true
    const getLeadsRes = await leadsRoute.GET(
      new NextRequest("http://localhost:3000/api/business/public-enquiry/leads?all=1")
    );
    expect(getLeadsRes.status).toBe(200);

    // Public form is closed and submission is rejected server-side
    const closedA = await mysqlGetPublicBusinessBySlug("business-a-gym");
    expect(closedA?.leads_management_enabled).toBe(true);
    expect(closedA?.public_enquiry_feature_enabled).toBe(false);
    expect(closedA?.public_enquiry_enabled).toBe(true); // preserved!
    expect(closedA?.public_enquiry_options).toEqual([]);
    expect(closedA?.phone).toBeNull();

    const submitBlocked = await mysqlSubmitPublicEnquiryServer({
      slug: "business-a-gym",
      fullName: "Blocked Visitor",
      phone: "9876599999",
      clientIp: "127.0.0.1",
    });
    expect(submitBlocked).toEqual({
      ok: false,
      statusCode: 404,
      error: "This enquiry form is currently closed or unavailable.",
    });

    // Re-enabling restores access without losing Business Admin's previous public_enquiry_enabled state
    bizA.publicEnquiryFeatureEnabled = true;
    const reopenedA = await mysqlGetPublicBusinessBySlug("business-a-gym");
    expect(reopenedA?.public_enquiry_feature_enabled).toBe(true);
    expect(reopenedA?.public_enquiry_enabled).toBe(true);
    expect(reopenedA?.public_enquiry_options).toEqual(["Monthly Plan", "Free Trial"]);
  });
});
