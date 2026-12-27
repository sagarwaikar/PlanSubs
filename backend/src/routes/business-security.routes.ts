import { Router } from "express";
import { requireFeature } from "../middleware/auth.middleware";
import { assertTenantOwnership, requireTenant } from "../middleware/tenant.middleware";

export const businessSecurityRouter = Router();

// Tenant-isolated business context endpoint (Phase 6 verification + SPA bootstrap)
businessSecurityRouter.get("/context", requireTenant, (req, res) => {
  res.status(200).setHeader("Cache-Control", "no-store").json({
    businessId: req.tenantId,
    business: req.auth!.business,
    user: req.auth!.user,
  });
});

// Feature-gated probe to prove disabled features return 403 even on direct API requests
businessSecurityRouter.get(
  "/public-website/status",
  requireTenant,
  requireFeature("publicWebsiteEnabled", "Public Website"),
  (req, res) => {
    res.status(200).setHeader("Cache-Control", "no-store").json({
      businessId: req.tenantId,
      publicUsername: req.auth!.business?.publicUsername || null,
      published: req.auth!.business?.features.publicWebsitePublished || false,
    });
  }
);

// Exported helper check route used by Phase 6 isolation verification
businessSecurityRouter.get("/tenant-check/:ownerBusinessId", requireTenant, (req, res) => {
  const ownerBusinessId = String(req.params.ownerBusinessId || "");
  if (!assertTenantOwnership(ownerBusinessId, req.tenantId!)) {
    res.status(404).setHeader("Cache-Control", "no-store").json({
      error: "Record not found.",
    });
    return;
  }
  res.status(200).setHeader("Cache-Control", "no-store").json({
    ok: true,
    businessId: req.tenantId,
  });
});
