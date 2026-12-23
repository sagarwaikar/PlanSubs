"use client";

import React, { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useDataStore } from "@/lib/use-store";
import {
  durationToDays,
  formatCurrency,
  formatDate,
  formatPlanDuration,
  getCurrencySymbol,
  getMembershipPlanUsage,
  inferDurationUnitAndValue,
  type PlanDurationUnit,
} from "@/lib/utils";
import {
  QrCode,
  Save,
  Plus,
  Clock,
  CheckCircle2,
  Edit3,
  Archive,
  RotateCcw,
  Download,
  Globe,
  Lock,
  Palette,
  MapPin,
  Sliders,
  Users,
  Award,
} from "lucide-react";
import type { Business, BusinessCategory, MembershipPlan } from "@/types";
import { BusinessBrandingPanel } from "@/components/settings/business-branding-panel";
import { BusinessFeatureManagementPanel } from "@/components/settings/feature-management-ui";
import { PublicWebsiteSettingsPanel } from "@/components/settings/public-website-settings-panel";
import { PageHeader } from "@/components/ui/page-header";
import { MotionFadeIn } from "@/components/ui/motion-primitives";
import { toast as sonnerToast } from "sonner";
import { QrAttendancePosterCard } from "@/components/business/qr-attendance-poster-card";
import { ImportHistoryPanel } from "@/components/imports/import-history-panel";
import { ExportHistoryPanel } from "@/components/exports/export-history-panel";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { COMMON_TIMEZONES, DEFAULT_BUSINESS_TIMEZONE } from "@/lib/attendance-utils";
import {
  QR_ATTENDANCE_ALLOWED_RADIUS_METRES,
  QR_ATTENDANCE_MAX_ACCURACY_METRES,
} from "@/lib/attendance-gps";
import { getEnabledPaymentMethods, isDirectUpiEnabled } from "@/lib/payment-options";
import { processSafeLogoUpload } from "@/lib/brand-themes";
import type { AttendanceLocationValue } from "@/components/business/attendance-location-picker";
import {
  DEFAULT_MEMBERSHIP_PAUSE_SETTINGS,
  normalizeMembershipPauseSettings,
} from "@/lib/membership-pause";
import {
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
} from "@/lib/membership-grace-period";
import type { MembershipPauseSettings } from "@/types";

const VALID_SETTINGS_TABS = [
  "profile",
  "branding",
  "features",
  "website",
  "plans",
  "membership-pause",
  "grace-period",
  "templates",
  "account",
] as const;

const AttendanceLocationPicker = dynamic(
  () => import("@/components/business/attendance-location-picker").then((mod) => mod.AttendanceLocationPicker),
  { ssr: false }
);

export default function BusinessSettingsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab");

  const {
    currentBusiness,
    businessMembers,
    businessPlans,
    businessTemplates,
    businessLogs,
    updateBusinessSettings,
    addMembershipPlan,
    updateMembershipPlan,
    updateTemplate,
  } = useDataStore();

  const validUrlTab =
    initialTabParam && (VALID_SETTINGS_TABS as readonly string[]).includes(initialTabParam)
      ? initialTabParam === "membership-pause" || initialTabParam === "grace-period"
        ? "features"
        : initialTabParam
      : null;
  const [manualTabSelection, setManualTabSelection] = useState<{
    urlParam: string | null;
    tab: string;
  } | null>(null);
  const leadsEnabled = currentBusiness?.leads_management_enabled !== false;
  const publicEnquiryAllowed =
    leadsEnabled && currentBusiness?.public_enquiry_feature_enabled !== false;
  const activeTab =
    (manualTabSelection && manualTabSelection.urlParam === initialTabParam
      ? manualTabSelection.tab
      : null) ??
    validUrlTab ??
    "profile";
  const [regeneratedQrToken, setRegeneratedQrToken] = useState<string | null>(null);
  const planUsage = useMemo(
    () => getMembershipPlanUsage(businessPlans, businessMembers),
    [businessPlans, businessMembers]
  );

  // Business Profile Form
  const [profileForm, setProfileForm] = useState({
    name: currentBusiness?.name || "",
    category: (currentBusiness?.category || "gym") as BusinessCategory,
    phone: currentBusiness?.phone || "",
    email: currentBusiness?.email || "",
    address: currentBusiness?.address || "",
    business_description: currentBusiness?.business_description || "",
    logo_url: currentBusiness?.logo_url || "",
    instagram_url: currentBusiness?.instagram_url || "",
    facebook_url: currentBusiness?.facebook_url || "",
    google_business_url: currentBusiness?.google_business_url || "",
    upi_id: currentBusiness?.upi_id || "",
    upi_name: currentBusiness?.upi_name || "",
    upi_qr_url: currentBusiness?.upi_qr_url || "",
    attendance_latitude: (currentBusiness?.attendance_latitude ?? null) as number | null,
    attendance_longitude: (currentBusiness?.attendance_longitude ?? null) as number | null,
    attendance_location_accuracy_m: (currentBusiness?.attendance_location_accuracy_m ?? null) as number | null,
    attendance_location_updated_at: currentBusiness?.attendance_location_updated_at || "",
    attendance_location_address: currentBusiness?.attendance_location_address || "",
    timezone: currentBusiness?.timezone || DEFAULT_BUSINESS_TIMEZONE,
  });
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [qrImageError, setQrImageError] = useState("");
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationSaving, setLocationSaving] = useState(false);
  const [locationSaved, setLocationSaved] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [savedLocation, setSavedLocation] = useState<{
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    address: string;
    updatedAt: string;
  }>(() => ({
    latitude:
      typeof currentBusiness?.attendance_latitude === "number"
        ? currentBusiness.attendance_latitude
        : null,
    longitude:
      typeof currentBusiness?.attendance_longitude === "number"
        ? currentBusiness.attendance_longitude
        : null,
    accuracy:
      typeof currentBusiness?.attendance_location_accuracy_m === "number"
        ? currentBusiness.attendance_location_accuracy_m
        : null,
    address: currentBusiness?.attendance_location_address || "",
    updatedAt: currentBusiness?.attendance_location_updated_at || "",
  }));
  const [draftLatInput, setDraftLatInput] = useState(() =>
    typeof currentBusiness?.attendance_latitude === "number"
      ? String(currentBusiness.attendance_latitude)
      : ""
  );
  const [draftLngInput, setDraftLngInput] = useState(() =>
    typeof currentBusiness?.attendance_longitude === "number"
      ? String(currentBusiness.attendance_longitude)
      : ""
  );
  const [locationEditing, setLocationEditing] = useState(
    () => currentBusiness?.attendance_latitude == null || currentBusiness?.attendance_longitude == null
  );
  const [pauseSettings, setPauseSettings] = useState<MembershipPauseSettings>(
    () =>
      normalizeMembershipPauseSettings(currentBusiness?.membership_pause_settings) ||
      DEFAULT_MEMBERSHIP_PAUSE_SETTINGS
  );
  const [pauseSettingsSaving, setPauseSettingsSaving] = useState(false);
  const [pauseSettingsSaved, setPauseSettingsSaved] = useState(false);
  const [pauseSettingsError, setPauseSettingsError] = useState("");
  const [gracePeriodDays, setGracePeriodDays] = useState(
    currentBusiness?.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS
  );
  const [graceSettingsSaving, setGraceSettingsSaving] = useState(false);
  const [graceSettingsSaved, setGraceSettingsSaved] = useState(false);
  const [graceSettingsError, setGraceSettingsError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/business/profile", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!active || !data?.business) return;
        const apiLat =
          data.business.attendance_latitude !== null &&
          data.business.attendance_latitude !== undefined &&
          Number.isFinite(Number(data.business.attendance_latitude))
            ? Number(data.business.attendance_latitude)
            : null;
        const apiLng =
          data.business.attendance_longitude !== null &&
          data.business.attendance_longitude !== undefined &&
          Number.isFinite(Number(data.business.attendance_longitude))
            ? Number(data.business.attendance_longitude)
            : null;
        const apiAcc =
          data.business.attendance_location_accuracy_m !== null &&
          data.business.attendance_location_accuracy_m !== undefined &&
          Number.isFinite(Number(data.business.attendance_location_accuracy_m))
            ? Number(data.business.attendance_location_accuracy_m)
            : null;
        const apiLocAddress =
          typeof data.business.attendance_location_address === "string"
            ? data.business.attendance_location_address
            : "";
        const apiLocUpdatedAt =
          typeof data.business.attendance_location_updated_at === "string"
            ? data.business.attendance_location_updated_at
            : "";

        setProfileForm((current) => ({
          ...current,
          name: data.business.name || current.name,
          category: (data.business.category as BusinessCategory) || current.category,
          phone: data.business.phone || current.phone,
          email: data.business.email || current.email,
          address: data.business.address || current.address,
          business_description:
            typeof data.business.business_description === "string"
              ? data.business.business_description
              : current.business_description,
          logo_url:
            typeof data.business.logo_url === "string" ? data.business.logo_url : current.logo_url,
          instagram_url: data.business.instagram_url || current.instagram_url,
          facebook_url: data.business.facebook_url || current.facebook_url,
          google_business_url: data.business.google_business_url || current.google_business_url,
          upi_id: data.business.upi_id || current.upi_id,
          upi_name: data.business.upi_name || current.upi_name,
          upi_qr_url: data.business.upi_qr_url || current.upi_qr_url,
          attendance_latitude: apiLat ?? current.attendance_latitude,
          attendance_longitude: apiLng ?? current.attendance_longitude,
          attendance_location_accuracy_m: apiAcc ?? current.attendance_location_accuracy_m,
          attendance_location_updated_at: apiLocUpdatedAt || current.attendance_location_updated_at,
          attendance_location_address: apiLocAddress || current.attendance_location_address,
          timezone: data.business.timezone || current.timezone || DEFAULT_BUSINESS_TIMEZONE,
        }));
        if (apiLat !== null && apiLng !== null) {
          setSavedLocation({
            latitude: apiLat,
            longitude: apiLng,
            accuracy: apiAcc,
            address: apiLocAddress,
            updatedAt: apiLocUpdatedAt,
          });
          setDraftLatInput(String(apiLat));
          setDraftLngInput(String(apiLng));
          setLocationEditing(false);
        }
        const savedPauseSettings = normalizeMembershipPauseSettings(
          data.business.membership_pause_settings
        );
        if (savedPauseSettings) setPauseSettings(savedPauseSettings);
        setGracePeriodDays(
          typeof data.business.grace_period_days === "number"
            ? data.business.grace_period_days
            : DEFAULT_GRACE_PERIOD_DAYS
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Add / Edit Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDurationValue, setPlanDurationValue] = useState<number>(1);
  const [planDurationUnit, setPlanDurationUnit] = useState<PlanDurationUnit>("months");
  const [planForm, setPlanForm] = useState({
    name: "",
    duration_days: 30,
    price: 1500,
    grace_period_days: 3,
    description: "",
    is_active: true,
  });

  // Template Editing
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>("renewal_reminder");
  const activeTemplate =
    businessTemplates.find((t) => t.template_key === selectedTemplateKey) || businessTemplates[0];
  const [templateContent, setTemplateContent] = useState(activeTemplate?.content || "");
  const [templateSaved, setTemplateSaved] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentBusiness) return;
    setProfileError("");

    try {
      const response = await fetch("/api/business/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profileForm.name,
          category: profileForm.category,
          phone: profileForm.phone,
          address: profileForm.address,
          business_description: profileForm.business_description,
          upi_id: profileForm.upi_id,
          upi_name: profileForm.upi_name,
          upi_qr_url: profileForm.upi_qr_url,
          instagram_url: profileForm.instagram_url,
          facebook_url: profileForm.facebook_url,
          google_business_url: profileForm.google_business_url,
          timezone: profileForm.timezone,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        setProfileError(result.error || "Could not save business profile.");
        return;
      }
      const result = (await response.json().catch(() => ({}))) as {
        business?: Partial<Business>;
      };
      updateBusinessSettings(currentBusiness.id, {
        name: profileForm.name,
        category: profileForm.category,
        phone: profileForm.phone,
        address: profileForm.address,
        business_description: profileForm.business_description,
        upi_id: profileForm.upi_id,
        upi_name: profileForm.upi_name,
        upi_qr_url:
          typeof result.business?.upi_qr_url === "string"
            ? result.business.upi_qr_url
            : profileForm.upi_qr_url,
        instagram_url: profileForm.instagram_url,
        facebook_url: profileForm.facebook_url,
        google_business_url: profileForm.google_business_url,
        timezone: profileForm.timezone,
      });
      if (typeof result.business?.upi_qr_url === "string") {
        setProfileForm((current) => ({ ...current, upi_qr_url: result.business?.upi_qr_url || "" }));
      }
    } catch {
      setProfileError("Could not save business profile. Check your connection and try again.");
      return;
    }

    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2500);
  };

  const handleCaptureAttendanceLocation = () => {
    setLocationError("");
    setLocationSaved(false);
    if (!navigator.geolocation) {
      setLocationError("Location services are not available in this browser. Use the Map or Manual Coordinates instead.");
      return;
    }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        const acc = Number.isFinite(position.coords.accuracy)
          ? Number(position.coords.accuracy.toFixed(2))
          : null;
        if (acc !== null && acc > QR_ATTENDANCE_MAX_ACCURACY_METRES) {
          setLocationBusy(false);
          setLocationError(
            `This device returned low location accuracy (${Math.round(acc)} m; must be within ${QR_ATTENDANCE_MAX_ACCURACY_METRES} m). Laptops and desktops often use approximate IP location — please use Search Map, drag the pin onto your building, or enter Latitude & Longitude manually.`
          );
          return;
        }
        setDraftLatInput(String(lat));
        setDraftLngInput(String(lng));
        setProfileForm((current) => ({
          ...current,
          attendance_latitude: lat,
          attendance_longitude: lng,
          attendance_location_accuracy_m: acc,
          attendance_location_address: "",
        }));
        setLocationBusy(false);
      },
      (error) => {
        setLocationBusy(false);
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission denied. You can select the location on the map or enter Latitude & Longitude manually."
            : "Unable to retrieve device GPS. Select the location on the map or enter coordinates manually."
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  };

  const handleMapLocationChange = (location: AttendanceLocationValue) => {
    setLocationError("");
    setLocationSaved(false);
    setDraftLatInput(String(location.latitude));
    setDraftLngInput(String(location.longitude));
    setProfileForm((current) => ({
      ...current,
      attendance_latitude: location.latitude,
      attendance_longitude: location.longitude,
      attendance_location_accuracy_m: location.accuracy ?? null,
      attendance_location_address: location.address ?? "",
    }));
  };

  const handleSaveAttendanceLocation = async () => {
    if (!currentBusiness) return;
    setLocationError("");
    setLocationSaved(false);

    const rawLat = draftLatInput.trim();
    const rawLng = draftLngInput.trim();
    if (!rawLat || !rawLng) {
      setLocationError("Both Latitude and Longitude are required.");
      return;
    }
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setLocationError("Latitude must be a valid number between -90 and 90.");
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setLocationError("Longitude must be a valid number between -180 and 180.");
      return;
    }

    setLocationSaving(true);
    try {
      const response = await fetch("/api/business/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendance_latitude: Number(lat.toFixed(6)),
          attendance_longitude: Number(lng.toFixed(6)),
          attendance_location_accuracy_m: profileForm.attendance_location_accuracy_m,
          attendance_location_address: profileForm.attendance_location_address || null,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        business?: Partial<Business>;
      };
      if (!response.ok || !result.business) {
        setLocationError(
          result.error || "Could not save business location. Previous location was preserved."
        );
        return;
      }

      const persistedLat = Number(result.business.attendance_latitude ?? lat);
      const persistedLng = Number(result.business.attendance_longitude ?? lng);
      const persistedAcc =
        result.business.attendance_location_accuracy_m !== undefined &&
        result.business.attendance_location_accuracy_m !== null
          ? Number(result.business.attendance_location_accuracy_m)
          : null;
      const persistedAddr =
        typeof result.business.attendance_location_address === "string"
          ? result.business.attendance_location_address
          : profileForm.attendance_location_address;
      const persistedUpdatedAt =
        typeof result.business.attendance_location_updated_at === "string"
          ? result.business.attendance_location_updated_at
          : new Date().toISOString();

      setSavedLocation({
        latitude: persistedLat,
        longitude: persistedLng,
        accuracy: persistedAcc,
        address: persistedAddr,
        updatedAt: persistedUpdatedAt,
      });
      setDraftLatInput(String(persistedLat));
      setDraftLngInput(String(persistedLng));
      setProfileForm((current) => ({
        ...current,
        attendance_latitude: persistedLat,
        attendance_longitude: persistedLng,
        attendance_location_accuracy_m: persistedAcc,
        attendance_location_address: persistedAddr,
        attendance_location_updated_at: persistedUpdatedAt,
      }));
      updateBusinessSettings(currentBusiness.id, {
        attendance_latitude: persistedLat,
        attendance_longitude: persistedLng,
        attendance_location_accuracy_m: persistedAcc,
        attendance_location_address: persistedAddr,
        attendance_location_updated_at: persistedUpdatedAt,
      });
      setLocationEditing(false);
      setLocationSaved(true);
      window.setTimeout(() => setLocationSaved(false), 3000);
    } catch {
      setLocationError("Network error while saving business location. Previous location was preserved.");
    } finally {
      setLocationSaving(false);
    }
  };

  const handleRegenerateAttendanceQr = async () => {
    const response = await fetch("/api/business/attendance/qr-token", { method: "POST" });
    const result = (await response.json().catch(() => ({}))) as { attendance_qr_token?: string; error?: string };
    if (!response.ok || !result.attendance_qr_token) throw new Error(result.error || "Could not regenerate the attendance QR.");
    setRegeneratedQrToken(result.attendance_qr_token);
    updateBusinessSettings(currentBusiness?.id || "", { attendance_qr_token: result.attendance_qr_token });
    setProfileError("");
    router.refresh();
  };

  const handleSavePauseSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentBusiness) return;
    setPauseSettingsError("");
    setPauseSettingsSaved(false);
    if (
      pauseSettings.enabled &&
      currentBusiness.membership_pause_enabled !== true
    ) {
      setPauseSettingsError("Membership Pause is unavailable. Contact your platform administrator.");
      return;
    }
    if (pauseSettings.max_total_days_per_membership < pauseSettings.max_days_per_pause) {
      setPauseSettingsError("The total pause limit must be at least as long as one pause.");
      return;
    }

    setPauseSettingsSaving(true);
    try {
      const response = await fetch("/api/business/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ membership_pause_settings: pauseSettings }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof result.error === "string" ? result.error : "Could not save pause settings."
        );
      }
      updateBusinessSettings(currentBusiness.id, {
        membership_pause_settings: pauseSettings,
      });
      setPauseSettingsSaved(true);
      window.setTimeout(() => setPauseSettingsSaved(false), 2500);
    } catch (error) {
      setPauseSettingsError(
        error instanceof Error ? error.message : "Could not save pause settings."
      );
    } finally {
      setPauseSettingsSaving(false);
    }
  };

  const handleSaveGraceSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentBusiness) return;
    setGraceSettingsError("");
    setGraceSettingsSaved(false);
    const validatedDays = normalizeGracePeriodDays(gracePeriodDays);
    if (validatedDays === null) {
      setGraceSettingsError("Grace Period duration must be between 1 and 90 calendar days.");
      return;
    }

    setGraceSettingsSaving(true);
    try {
      const response = await fetch("/api/business/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grace_period_days: validatedDays }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof result.error === "string" ? result.error : "Could not save Grace Period settings."
        );
      }
      updateBusinessSettings(currentBusiness.id, { grace_period_days: validatedDays });
      setGraceSettingsSaved(true);
      window.setTimeout(() => setGraceSettingsSaved(false), 2500);
    } catch (error) {
      setGraceSettingsError(
        error instanceof Error ? error.message : "Could not save Grace Period settings."
      );
    } finally {
      setGraceSettingsSaving(false);
    }
  };

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setAccountMessage("");
    if (!currentPassword) {
      setAccountMessage("Enter your current password.");
      return;
    }
    if (password.length < 8) {
      setAccountMessage("Use a strong password of at least 8 characters.");
      return;
    }
    if (password !== passwordConfirm) {
      setAccountMessage("Passwords do not match.");
      return;
    }
    setPasswordBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword: password,
          confirmPassword: passwordConfirm,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setAccountMessage(payload.error || "Could not update password.");
        return;
      }
      setCurrentPassword("");
      setPassword("");
      setPasswordConfirm("");
      setAccountMessage(payload.message || "Password updated successfully.");
    } catch {
      setAccountMessage("Network error while updating password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  const openCreatePlan = () => {
    setEditingPlanId(null);
    setPlanDurationValue(1);
    setPlanDurationUnit("months");
    setPlanForm({
      name: "",
      duration_days: 30,
      price: 1500,
      grace_period_days: 3,
      description: "",
      is_active: true,
    });
    setPlanModalOpen(true);
  };

  const openEditPlan = (plan: MembershipPlan) => {
    setEditingPlanId(plan.id);
    const inferred = inferDurationUnitAndValue(plan.duration_days);
    setPlanDurationValue(inferred.value);
    setPlanDurationUnit(inferred.unit);
    setPlanForm({
      name: plan.name,
      duration_days: plan.duration_days,
      price: plan.price,
      grace_period_days: plan.grace_period_days,
      description: plan.description || "",
      is_active: plan.is_active,
    });
    setPlanModalOpen(true);
  };

  const handleDurationChange = (nextValue: number, nextUnit: PlanDurationUnit) => {
    setPlanDurationValue(nextValue);
    setPlanDurationUnit(nextUnit);
    const computedDays = durationToDays(nextValue, nextUnit);
    setPlanForm((prev) => ({ ...prev, duration_days: computedDays }));
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planForm.name.trim() || planForm.price <= 0) {
      sonnerToast.error("Please provide a valid plan name and price.");
      return;
    }
    if (
      !Number.isFinite(planForm.duration_days) ||
      planForm.duration_days < 1 ||
      planForm.duration_days > 3650
    ) {
      sonnerToast.error("Plan duration must be between 1 and 3,650 days.");
      return;
    }
    const normalizedDescription = planForm.description.replace(/\r\n/g, "\n");
    if (normalizedDescription.length > 1000) {
      sonnerToast.error("Description must be 1,000 characters or fewer.");
      return;
    }
    const payload = {
      ...planForm,
      name: planForm.name.trim(),
      description:
        normalizedDescription.trim().length > 0
          ? normalizedDescription.replace(/^\n+|\n+$/g, "")
          : "",
    };
    if (editingPlanId) {
      updateMembershipPlan(editingPlanId, payload);
      sonnerToast.success("Plan updated ✅", { description: `${payload.name} saved.` });
    } else {
      addMembershipPlan(payload);
      sonnerToast.success("Plan added ✅", { description: `${payload.name} created.` });
    }
    setPlanModalOpen(false);
  };

  const handleSaveTemplate = () => {
    if (!activeTemplate) return;
    updateTemplate(activeTemplate.id, templateContent);
    setTemplateSaved(true);
    sonnerToast.success("Template saved ✅");
    window.setTimeout(() => setTemplateSaved(false), 2500);
  };

  return (
    <div className="space-y-6">
      <MotionFadeIn>
        <PageHeader
          icon={<Sliders className="w-5 h-5" />}
          title="Business Settings"
          description="Manage your business profile, brand colour theme, payment options, attendance, plans, templates, and activity logs."
        />
      </MotionFadeIn>

      <MotionFadeIn delay={0.05}>
      <Tabs
        value={activeTab}
        onValueChange={(nextTab) =>
          setManualTabSelection({ urlParam: initialTabParam, tab: nextTab })
        }
      >
        <TabsList>
          <TabsTrigger value="profile">Profile & Payments</TabsTrigger>
          <TabsTrigger value="branding">
            <Palette className="w-3.5 h-3.5" /> Business Branding
          </TabsTrigger>
          <TabsTrigger value="features">
            <Sliders className="w-3.5 h-3.5" /> Features
          </TabsTrigger>
          {currentBusiness?.public_website_enabled === true && (
            <TabsTrigger value="website">
              <Globe className="w-3.5 h-3.5" /> Public Website
            </TabsTrigger>
          )}
          <TabsTrigger value="plans">Membership Plans</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="account">Account & Logs</TabsTrigger>
        </TabsList>

        {/* ============================================================== */}
        {/* TAB 1: BUSINESS PROFILE & PAYMENT SETTINGS */}
        {/* ============================================================== */}
        <TabsContent value="profile" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <Card className={`${isDirectUpiEnabled(currentBusiness?.payment_options) ? "lg:col-span-2" : "lg:col-span-3"} border-[#EAE5EF] bg-white`}>
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F]">
                  {isDirectUpiEnabled(currentBusiness?.payment_options)
                    ? "Business Details & Direct UPI Configuration"
                    : "Business Details & Payment Options"}
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Used on member receipts, WhatsApp reminders, and your static Business UPI QR.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2">
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Business / Centre Name *
                      </label>
                      <Input
                        required
                        value={profileForm.name}
                        onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">Category</label>
                      <select
                        className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                        value={profileForm.category}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            category: e.target.value as BusinessCategory,
                          })
                        }
                      >
                        <option value="gym">Gym & Fitness</option>
                        <option value="coaching">Tuition & Coaching</option>
                        <option value="library">Library / Reading Room</option>
                        <option value="yoga">Yoga Studio</option>
                        <option value="dance">Dance & Music</option>
                        <option value="sports">Sports Academy</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Official Contact Phone *
                      </label>
                      <Input
                        required
                        value={profileForm.phone}
                        onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Local Timezone
                      </label>
                      <select
                        className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                        value={profileForm.timezone}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, timezone: e.target.value })
                        }
                      >
                        {COMMON_TIMEZONES.map((tz) => (
                          <option key={tz.value} value={tz.value}>
                            {tz.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">
                      Centre Address
                    </label>
                    <Input
                      value={profileForm.address}
                      onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    />
                  </div>

                  {/* Super Admin Managed Payment Options Summary + Conditional Direct UPI Config */}
                  <div className="pt-3 border-t border-[#EAE5EF] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 text-xs">
                      <span className="font-semibold text-[#18121F]">
                        Enabled Payment Options (Super Admin Managed)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {getEnabledPaymentMethods(currentBusiness?.payment_options).map((opt) => (
                          <Badge key={opt.value} variant="secondary" className="text-[10px]">
                            {opt.label}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    {isDirectUpiEnabled(currentBusiness?.payment_options) && (
                      <>
                        <div className="flex items-center gap-2">
                          <QrCode
                            className="w-4 h-4"
                            style={{ color: "var(--brand-primary, #581C87)" }}
                          />
                          <h4 className="text-xs font-bold text-[#18121F] uppercase tracking-wider">
                            Direct UPI Collection (Zero Gateway Fee)
                          </h4>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-xs font-semibold text-[#18121F]">
                              UPI VPA / ID *
                            </label>
                            <Input
                              required
                              placeholder="e.g. mybusiness@icici"
                              value={profileForm.upi_id}
                              onChange={(e) =>
                                setProfileForm({ ...profileForm, upi_id: e.target.value })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-semibold text-[#18121F]">
                              Merchant Display Name *
                            </label>
                            <Input
                              required
                              placeholder="e.g. Elite Fitness Club"
                              value={profileForm.upi_name}
                              onChange={(e) =>
                                setProfileForm({ ...profileForm, upi_name: e.target.value })
                              }
                            />
                          </div>
                        </div>
                        <div className="rounded-xl border border-dashed border-[#D9C9E8] bg-[#FAF7FC] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-[#18121F]">Business UPI QR (optional)</p>
                              <p className="text-[11px] text-[#5F5768]">Upload a static merchant QR for collection screens. Replace or remove it anytime.</p>
                            </div>
                            <label className="inline-flex cursor-pointer items-center rounded-lg border border-[#D9C9E8] bg-white px-3 py-2 text-xs font-semibold text-[#581C87] hover:bg-[#F3EFF7]">
                              {profileForm.upi_qr_url ? "Replace QR" : "Upload QR"}
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="sr-only"
                                onChange={async (event) => {
                                  const file = event.target.files?.[0];
                                  event.currentTarget.value = "";
                                  if (!file) return;
                                  setProfileError("");
                                  const processed = await processSafeLogoUpload(file, "UPI QR");
                                  if (!processed.ok) {
                                    setProfileError(processed.error);
                                    return;
                                  }
                                  setQrImageError("");
                                  setProfileForm((prev) => ({ ...prev, upi_qr_url: processed.dataUrl }));
                                }}
                              />
                            </label>
                          </div>
                          {profileForm.upi_qr_url && <div className="mt-3 flex flex-wrap items-start gap-3"><img src={profileForm.upi_qr_url} alt="Business UPI QR preview" onError={() => setQrImageError("The saved QR image could not be loaded.")} className="h-24 w-24 rounded-lg border border-[#EAE5EF] bg-white object-contain p-1" /><div className="space-y-1"><Button type="button" size="sm" variant="ghost" className="text-xs text-rose-600" onClick={() => { setQrImageError(""); setProfileForm((prev) => ({ ...prev, upi_qr_url: "" })); }}>Remove QR</Button>{qrImageError && <p role="alert" className="text-[11px] text-rose-700">{qrImageError}</p>}</div></div>}
                        </div>
                      </>
                    )}
                  </div>

                  {profileError && (
                    <p role="alert" className="text-xs text-rose-700 font-medium">{profileError}</p>
                  )}

                  <div className="flex items-center gap-3 pt-1">
                    <Button type="submit" size="sm" className="gap-1.5">
                      <Save className="w-3.5 h-3.5" />{" "}
                      {isDirectUpiEnabled(currentBusiness?.payment_options)
                        ? "Save Profile & UPI"
                        : "Save Profile"}
                    </Button>
                    {profileSaved && (
                      <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Saved!
                      </span>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* Live UPI QR Preview (only when Direct UPI is enabled by Super Admin) */}
            {isDirectUpiEnabled(currentBusiness?.payment_options) && (
              <Card className="border-[#EAE5EF] bg-white">
                <CardHeader className="p-4 pb-1 text-center">
                  <CardTitle className="text-xs font-bold uppercase tracking-wider text-[#5F5768]">
                    Static Business UPI QR
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 flex flex-col items-center">
                  {profileForm.upi_qr_url ? (
                    <img
                      src={profileForm.upi_qr_url}
                      alt="Saved static business UPI QR"
                      onError={() => setQrImageError("The saved QR image could not be loaded.")}
                      className="h-44 w-44 max-w-full rounded-xl border border-[#EAE5EF] bg-white object-contain p-2"
                    />
                  ) : (
                    <p className="py-8 text-center text-xs text-[#5F5768]">Upload a static merchant QR to preview it here.</p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Unified Attendance Module (Access Status + Conditional QR Location & Desk Poster) */}
          {currentBusiness?.attendance_enabled !== false && (
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                    <Clock
                      className="w-4 h-4"
                      style={{ color: "var(--brand-primary, #581C87)" }}
                    />
                    Attendance Module
                  </CardTitle>
                  <CardDescription className="text-xs text-[#5F5768] mt-0.5">
                    Attendance permissions, QR check-in location, and desk poster in one place.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="success" className="text-[10px]">Enabled</Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    Manual:{" "}
                    {currentBusiness?.manual_attendance_enabled !== false ? "On" : "Off"}
                  </Badge>
                  <Badge
                    variant={currentBusiness?.qr_attendance_enabled ? "success" : "secondary"}
                    className="text-[10px]"
                  >
                    QR: {currentBusiness?.qr_attendance_enabled ? "On" : "Off"}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-5 pt-1 space-y-5">
              {currentBusiness?.qr_attendance_enabled ? (
                <>
                  {/* QR Attendance Location (shown only when QR Attendance is open) */}
                  <div className="rounded-xl border border-[#D9C9E8] bg-[#FAF7FC] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18121F]">
                          <MapPin className="h-4 w-4 text-[#581C87]" /> QR Attendance Location
                        </div>
                        <p className="mt-1 text-[11px] text-[#5F5768]">
                          Configure your centre entrance via Map or Manual Coordinates (or optional device GPS). QR check-in requires verified GPS within {QR_ATTENDANCE_ALLOWED_RADIUS_METRES} metres.
                        </p>
                      </div>
                      <Badge
                        variant={
                          savedLocation.latitude !== null && savedLocation.longitude !== null
                            ? "success"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {savedLocation.latitude !== null && savedLocation.longitude !== null
                          ? "Configured"
                          : "Not configured"}
                      </Badge>
                    </div>
                    {!locationEditing &&
                    savedLocation.latitude !== null &&
                    savedLocation.longitude !== null ? (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-emerald-800">
                            Configured · Attendance radius {QR_ATTENDANCE_ALLOWED_RADIUS_METRES} metres
                          </p>
                          {locationSaved && (
                            <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Location saved
                            </span>
                          )}
                        </div>
                        {(savedLocation.address || profileForm.address) && (
                          <p className="text-[11px] text-emerald-900">
                            {savedLocation.address || profileForm.address}
                          </p>
                        )}
                        <p className="text-[11px] font-mono text-emerald-900">
                          {savedLocation.latitude.toFixed(6)}, {savedLocation.longitude.toFixed(6)}
                          {savedLocation.accuracy !== null
                            ? ` · GPS accuracy ${Math.round(savedLocation.accuracy)} m`
                            : ""}
                        </p>
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setLocationError("");
                              setDraftLatInput(String(savedLocation.latitude));
                              setDraftLngInput(String(savedLocation.longitude));
                              setLocationEditing(true);
                            }}
                            className="text-xs"
                          >
                            Change Location
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="text-[11px] font-semibold text-[#581C87]">
                          Option A — Select Location on Map
                        </div>
                        <AttendanceLocationPicker
                          value={
                            Number.isFinite(Number(draftLatInput)) &&
                            Number.isFinite(Number(draftLngInput)) &&
                            draftLatInput.trim() !== "" &&
                            draftLngInput.trim() !== ""
                              ? {
                                  latitude: Number(draftLatInput),
                                  longitude: Number(draftLngInput),
                                  address: profileForm.attendance_location_address,
                                  accuracy: profileForm.attendance_location_accuracy_m,
                                }
                              : null
                          }
                          onChange={handleMapLocationChange}
                        />
                        <div className="pt-1 border-t border-[#E6DCF2] space-y-2">
                          <div className="text-[11px] font-semibold text-[#581C87]">
                            Option B — Manual Coordinates
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#18121F]">
                                Latitude (-90 to 90)
                              </label>
                              <Input
                                type="number"
                                step="any"
                                min={-90}
                                max={90}
                                placeholder="e.g. 12.971599"
                                value={draftLatInput}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setDraftLatInput(raw);
                                  setLocationError("");
                                  setLocationSaved(false);
                                  const num = Number(raw);
                                  setProfileForm((current) => ({
                                    ...current,
                                    attendance_latitude:
                                      raw.trim() !== "" && Number.isFinite(num) ? num : null,
                                    attendance_location_accuracy_m: null,
                                    attendance_location_address: "",
                                  }));
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#18121F]">
                                Longitude (-180 to 180)
                              </label>
                              <Input
                                type="number"
                                step="any"
                                min={-180}
                                max={180}
                                placeholder="e.g. 77.594563"
                                value={draftLngInput}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setDraftLngInput(raw);
                                  setLocationError("");
                                  setLocationSaved(false);
                                  const num = Number(raw);
                                  setProfileForm((current) => ({
                                    ...current,
                                    attendance_longitude:
                                      raw.trim() !== "" && Number.isFinite(num) ? num : null,
                                    attendance_location_accuracy_m: null,
                                    attendance_location_address: "",
                                  }));
                                }}
                              />
                            </div>
                          </div>
                        </div>
                        {draftLatInput.trim() !== "" &&
                          draftLngInput.trim() !== "" &&
                          Number.isFinite(Number(draftLatInput)) &&
                          Number.isFinite(Number(draftLngInput)) && (
                            <div className="rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 text-[11px] text-[#18121F] space-y-0.5">
                              <div>
                                Selected:{" "}
                                <strong className="font-mono">
                                  {Number(draftLatInput).toFixed(6)},{" "}
                                  {Number(draftLngInput).toFixed(6)}
                                </strong>
                                {profileForm.attendance_location_accuracy_m !== null
                                  ? ` · GPS accuracy ${Math.round(profileForm.attendance_location_accuracy_m)} m`
                                  : ""}
                                {` · Radius ${QR_ATTENDANCE_ALLOWED_RADIUS_METRES} m`}
                              </div>
                              {profileForm.attendance_location_address && (
                                <div className="text-[#5F5768] truncate">
                                  {profileForm.attendance_location_address}
                                </div>
                              )}
                            </div>
                          )}
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleCaptureAttendanceLocation}
                            disabled={locationBusy || locationSaving}
                            className="gap-1.5 text-xs"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            {locationBusy ? "Reading GPS..." : "Use Current Device Location"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleSaveAttendanceLocation()}
                            disabled={locationSaving || !draftLatInput.trim() || !draftLngInput.trim()}
                            className="text-xs"
                          >
                            {locationSaving ? "Saving..." : "Save Business Location"}
                          </Button>
                          {savedLocation.latitude !== null && savedLocation.longitude !== null && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={locationSaving}
                              onClick={() => {
                                setLocationError("");
                                setDraftLatInput(String(savedLocation.latitude));
                                setDraftLngInput(String(savedLocation.longitude));
                                setProfileForm((current) => ({
                                  ...current,
                                  attendance_latitude: savedLocation.latitude,
                                  attendance_longitude: savedLocation.longitude,
                                  attendance_location_accuracy_m: savedLocation.accuracy,
                                  attendance_location_address: savedLocation.address,
                                }));
                                setLocationEditing(false);
                              }}
                              className="text-xs text-[#5F5768]"
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                        <p className="text-[11px] text-[#5F5768]">
                          Review the selected coordinates before saving. GPS accuracy is recorded when the optional device-location helper is used.
                        </p>
                      </div>
                    )}
                    {locationError && (
                      <p role="alert" className="text-xs font-medium text-rose-700">
                        {locationError}
                      </p>
                    )}
                  </div>

                  {/* QR Attendance Desk Poster */}
                  {(regeneratedQrToken || currentBusiness?.attendance_qr_token) && (
                    <QrAttendancePosterCard
                      businessName={currentBusiness.name}
                      qrToken={regeneratedQrToken || currentBusiness.attendance_qr_token || ""}
                      onRegenerate={async () => {
                        try {
                          await handleRegenerateAttendanceQr();
                        } catch (error) {
                          setProfileError(
                            error instanceof Error
                              ? error.message
                              : "Could not regenerate the attendance QR."
                          );
                        }
                      }}
                    />
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs text-[#5F5768]">
                  QR Attendance Location and Desk QR Poster are hidden because QR Check-In is turned off{" "}
                  by your Super Admin. Contact MemSubs support to adjust Attendance permissions.
                </div>
              )}
            </CardContent>
          </Card>
          )}
        </TabsContent>

        {/* ============================================================== */}
        {/* CENTRALIZED BUSINESS FEATURE MANAGEMENT TAB */}
        {/* ============================================================== */}
        <TabsContent value="features" className="space-y-6">
          <BusinessFeatureManagementPanel
            currentBusiness={currentBusiness}
            pauseSettings={pauseSettings}
            setPauseSettings={setPauseSettings}
            handleSavePauseSettings={handleSavePauseSettings}
            pauseSettingsSaving={pauseSettingsSaving}
            pauseSettingsSaved={pauseSettingsSaved}
            pauseSettingsError={pauseSettingsError}
            gracePeriodDays={gracePeriodDays}
            setGracePeriodDays={setGracePeriodDays}
            handleSaveGraceSettings={handleSaveGraceSettings}
            graceSettingsSaving={graceSettingsSaving}
            graceSettingsSaved={graceSettingsSaved}
            graceSettingsError={graceSettingsError}
            onOpenLocationSettings={() =>
              setManualTabSelection({ urlParam: initialTabParam, tab: "profile" })
            }
            onOpenPublicFormSettings={() =>
              setManualTabSelection({ urlParam: initialTabParam, tab: "website" })
            }
          />
        </TabsContent>

        {/* ============================================================== */}
        {/* TAB 2: BUSINESS BRANDING STUDIO */}
        {/* ============================================================== */}
        <TabsContent value="branding">
          <BusinessBrandingPanel
            businessName={profileForm.name || currentBusiness?.name || "Business Workspace"}
            initialLogoUrl={profileForm.logo_url || currentBusiness?.logo_url || ""}
            initialTheme={currentBusiness?.brand_theme}
            onSaved={({ logo_url, brand_theme }) => {
              setProfileForm((prev) => ({ ...prev, logo_url }));
              if (currentBusiness) {
                updateBusinessSettings(currentBusiness.id, { logo_url, brand_theme });
              }
            }}
          />
        </TabsContent>

        {/* ============================================================== */}
        {/* PUBLIC WEBSITE TAB (VISIBLE ONLY WHEN ENABLED BY SUPER ADMIN) */}
        {/* ============================================================== */}
        {currentBusiness?.public_website_enabled === true && (
          <TabsContent value="website" className="space-y-6">
            <PublicWebsiteSettingsPanel />
          </TabsContent>
        )}

        {/* ============================================================== */}
        {/* TAB 3: MEMBERSHIP PLANS (WITH EDIT & ARCHIVE) */}
        {/* ============================================================== */}
        <TabsContent value="plans" className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#EAE5EF] bg-white px-5 py-4 shadow-2xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#18121F]">Membership Plans</h3>
                <Badge
                  variant="secondary"
                  className="text-[11px] bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] tabular-nums"
                >
                  {businessPlans.filter((p) => p.is_active).length} active
                </Badge>
                <span className="text-[11px] text-[#5F5768] tabular-nums">
                  •{" "}
                  {Object.values(planUsage.countsByPlanId).reduce((sum, n) => sum + n, 0)}{" "}
                  enrolled members
                </span>
              </div>
              <p className="text-xs text-[#5F5768]">
                Create, edit, or archive plans. Archived plans stay intact in existing member history.
              </p>
            </div>
            <Button
              size="sm"
              onClick={openCreatePlan}
              className="h-9 px-3.5 text-xs font-semibold gap-1.5 self-start sm:self-center shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add New Plan
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {businessPlans.map((plan) => {
              const activeMemberCount = planUsage.countsByPlanId[plan.id] ?? 0;
              const isMostPopular = plan.id === planUsage.mostPopularPlanId;
              const isUnusedActiveOffer = plan.is_active && activeMemberCount === 0;
              return (
                <Card
                  key={plan.id}
                  className={`relative overflow-hidden bg-white flex flex-col justify-between transition-all duration-150 ${
                    isMostPopular
                      ? "border-[var(--brand-soft-border,#D8C4EC)] shadow-sm ring-1 ring-[var(--brand-primary,#581C87)]/10"
                      : "border-[#EAE5EF] shadow-2xs hover:border-[#D8C4EC]"
                  } ${!plan.is_active ? "opacity-75 bg-[#FAFAFC]" : ""}`}
                >
                  {isMostPopular && (
                    <div
                      className="h-1 w-full"
                      style={{
                        background:
                          "linear-gradient(90deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA))",
                      }}
                    />
                  )}
                  <CardHeader className="p-5 pb-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <CardTitle className="text-[15px] font-bold text-[#18121F] leading-snug">
                        {plan.name}
                      </CardTitle>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                        {isMostPopular && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] gap-1"
                          >
                            <Award className="w-3 h-3" aria-hidden="true" />
                            Most Popular
                          </Badge>
                        )}
                        <Badge
                          variant={plan.is_active ? "success" : "secondary"}
                          className="text-[10px] shrink-0"
                        >
                          {plan.is_active ? "Active" : "Archived"}
                        </Badge>
                      </div>
                    </div>
                    <CardDescription className="text-xs text-[#5F5768] whitespace-pre-line break-words leading-relaxed mt-1.5 line-clamp-3">
                      {plan.description || "Standard membership plan"}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="p-5 pt-1 space-y-4 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <div
                        style={{ color: "var(--brand-primary, #581C87)" }}
                        className="text-[28px] font-extrabold tracking-tight tabular-nums leading-none"
                      >
                        {formatCurrency(plan.price, currentBusiness?.currency || "INR")}
                      </div>
                      <span className="text-[11px] font-medium text-[#716879]">
                        per cycle
                      </span>
                    </div>

                    <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[#5F5768]">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#716879]" aria-hidden="true" />
                          Duration
                        </span>
                        <strong className="text-[#18121F] font-semibold tabular-nums">
                          {formatPlanDuration(plan.duration_days)}
                        </strong>
                      </div>
                      <div className="h-px bg-[#EAE5EF]" />
                      <div className="flex items-center justify-between gap-2 text-[#5F5768]">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#716879]" aria-hidden="true" />
                          Active Members
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <strong
                            className={`tabular-nums ${
                              activeMemberCount > 0
                                ? "text-[#18121F] font-semibold"
                                : "text-[#716879] font-medium"
                            }`}
                          >
                            {activeMemberCount === 0
                              ? "0"
                              : `${activeMemberCount} ${
                                  activeMemberCount === 1 ? "member" : "members"
                                }`}
                          </strong>
                          {isUnusedActiveOffer && (
                            <span className="rounded-full bg-[#F3EFF7] px-2 py-0.5 text-[10px] font-medium text-[#5F5768]">
                              Unused
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="pt-1 flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditPlan(plan)}
                        className="flex-1 h-9 text-xs font-medium gap-1.5 border-[#EAE5EF] hover:border-[#D8C4EC] hover:bg-[#FAF7FC]"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Edit Plan
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          updateMembershipPlan(plan.id, { is_active: !plan.is_active })
                        }
                        className={`h-9 px-3 text-xs font-medium gap-1.5 ${
                          plan.is_active
                            ? "text-[#5F5768] hover:text-[#18121F] hover:bg-[#F3EFF7]"
                            : "text-[#581C87] hover:bg-[#F3EFF7]"
                        }`}
                        title={plan.is_active ? "Archive plan" : "Restore plan"}
                      >
                        {plan.is_active ? (
                          <>
                            <Archive className="w-3.5 h-3.5" aria-hidden="true" /> Archive
                          </>
                        ) : (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Restore
                          </>
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ============================================================== */}
        {/* TAB 4: WHATSAPP TEMPLATES & PUBLIC ENQUIRY FORM */}
        {/* ============================================================== */}
        <TabsContent value="templates" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <Card className="lg:col-span-2 border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F]">
                  WhatsApp Reminder Templates
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Customize pre-filled messages opened when clicking 1-click WhatsApp actions.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2 space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Template Type</label>
                  <select
                    className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                    value={selectedTemplateKey}
                    onChange={(e) => {
                      setSelectedTemplateKey(e.target.value);
                      const t = businessTemplates.find(
                        (tmpl) => tmpl.template_key === e.target.value
                      );
                      if (t) setTemplateContent(t.content);
                    }}
                  >
                    <option value="renewal_reminder">Renewal Reminder (Upcoming Expiry)</option>
                    <option value="grace_alert">Grace Period Urgent Alert</option>
                    <option value="payment_receipt">Payment Receipt Notification</option>
                    <option value="lead_welcome">Lead Welcome & Inquiry Follow-up</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#18121F]">Message Content</label>
                    <span className="text-[11px] text-[#5F5768]">Tokens auto-filled</span>
                  </div>
                  <textarea
                    rows={5}
                    className="w-full rounded-lg border border-[#EAE5EF] p-3 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent,#A855F7)]/30"
                    value={templateContent}
                    onChange={(e) => setTemplateContent(e.target.value)}
                  />
                </div>

                <div className="p-3 bg-[#FAFAFC] rounded-xl border border-[#EAE5EF] text-xs space-y-1.5">
                  <span className="font-semibold text-[#18121F] block">Supported Tokens:</span>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    {[
                      "{member_name}",
                      "{plan_name}",
                      "{expiry_date}",
                      "{pending_amount}",
                      "{business_name}",
                      "{upi_id}",
                    ].map((tok) => (
                      <span
                        key={tok}
                        style={{
                          backgroundColor: "var(--brand-soft, #F3EFF7)",
                          color: "var(--brand-primary, #581C87)",
                          borderColor: "var(--brand-soft-border, #E5DAF1)",
                        }}
                        className="px-2 py-0.5 rounded border"
                      >
                        {tok}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Button size="sm" onClick={handleSaveTemplate} className="gap-1.5">
                    <Save className="w-3.5 h-3.5" /> Save Template
                  </Button>
                  {templateSaved && (
                    <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Saved!
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-[#5F5768]">
                  WhatsApp Preview
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-1">
                <div className="p-3 bg-[#e5ddd5] rounded-xl text-[#18121F] text-xs leading-relaxed">
                  <div className="bg-white p-3 rounded-lg rounded-tl-none shadow-xs text-[11px] space-y-1">
                    <p className="whitespace-pre-wrap">
                      {templateContent
                        .replace("{member_name}", "Rahul")
                        .replace("{plan_name}", "Monthly Membership")
                        .replace("{business_name}", currentBusiness?.name || "Elite Fitness")
                        .replace("{expiry_date}", "15 Nov 2026")
                        .replace("{pending_amount}", "₹1,800")
                        .replace("{upi_id}", currentBusiness?.upi_id || "elite@oksbi")}
                    </p>
                    <span className="text-[9px] text-[#5F5768] block text-right">10:30 AM ✓✓</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-bold text-[#18121F]">
                Sample Import Templates (Excel)
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Download ready-to-use Excel templates to prepare bulk imports for Members, Leads, or Member Payments.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <a
                  href="/api/business/imports/template?type=members&format=xlsx"
                  download
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs font-semibold text-[#18121F] hover:border-[#D8C4EC] hover:bg-[#FAF7FC] transition"
                >
                  <div>
                    <div>Members Template</div>
                    <div className="text-[11px] font-normal text-[#5F5768] mt-0.5">
                      Bulk member &amp; plan upload (.xlsx)
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-[#581C87] shrink-0" aria-hidden="true" />
                </a>

                <a
                  href="/api/business/imports/template?type=leads&format=xlsx"
                  download
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs font-semibold text-[#18121F] hover:border-[#D8C4EC] hover:bg-[#FAF7FC] transition"
                >
                  <div>
                    <div>Leads Template</div>
                    <div className="text-[11px] font-normal text-[#5F5768] mt-0.5">
                      Bulk prospect enquiries (.xlsx)
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-[#581C87] shrink-0" aria-hidden="true" />
                </a>

                <a
                  href="/api/business/imports/template?type=member_payments&format=xlsx"
                  download
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs font-semibold text-[#18121F] hover:border-[#D8C4EC] hover:bg-[#FAF7FC] transition"
                >
                  <div>
                    <div>Payments Template</div>
                    <div className="text-[11px] font-normal text-[#5F5768] mt-0.5">
                      Historical payment records (.xlsx)
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-[#581C87] shrink-0" aria-hidden="true" />
                </a>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ============================================================== */}
        {/* TAB 5: ACCOUNT, DATA EXPORTS & ACTIVITY LOGS */}
        {/* ============================================================== */}
        <TabsContent value="account" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                  <Lock className="w-4 h-4" style={{ color: "var(--brand-primary, #581C87)" }} />
                  Business Admin Account
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Update your workspace password (minimum 8 characters).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-5 pt-1">
                <div className="text-xs text-[#5F5768]">
                  Account email:{" "}
                  <span className="font-semibold text-[#18121F]">
                    {profileForm.email || "Managed by Super Admin"}
                  </span>
                </div>
                <form onSubmit={changePassword} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-semibold text-[#18121F] sm:col-span-2">
                    Current password
                    <Input
                      required
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#18121F]">
                    New password
                    <Input
                      required
                      type="password"
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#18121F]">
                    Confirm password
                    <Input
                      required
                      type="password"
                      minLength={8}
                      autoComplete="new-password"
                      value={passwordConfirm}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                    />
                  </label>
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                    <Button type="submit" size="sm" disabled={passwordBusy}>
                      {passwordBusy ? "Updating…" : "Update Password"}
                    </Button>
                    {accountMessage && (
                      <p role="status" className="text-xs font-medium text-[#581C87]">
                        {accountMessage}
                      </p>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                  <Download
                    className="w-4 h-4"
                    style={{ color: "var(--brand-primary, #581C87)" }}
                  />
                  Reports &amp; Data Exports
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Run filtered collection, membership, attendance, and lead reports or download Excel/CSV exports from the central Reports page.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-1 space-y-3">
                <p className="text-xs text-[#5F5768] leading-relaxed">
                  All exports generated from Reports, Members, Leads, and Renewals &amp; Payments are automatically recorded in your Export History below.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => router.push("/business/reports")}
                  className="text-xs h-9 gap-1.5 border-[#D8C4EC] text-[#581C87] hover:bg-[#FAF7FC]"
                >
                  Open Reports &amp; Exports →
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <div className="min-w-0">
                <CardTitle className="text-base font-bold text-[#18121F]">
                  Import &amp; Export History
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Audit trail of bulk imports (with error reports) and Excel/CSV exports.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-5 pt-1 space-y-6">
              <ImportHistoryPanel compact />
              <div className="border-t border-[#EAE5EF] pt-5">
                <ExportHistoryPanel scope="business" />
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#18121F]">Operational Activity Log</h3>
              <p className="text-xs text-[#5F5768]">
                Chronological audit trail of actions taken inside your centre.
              </p>
            </div>

            <Table embedded>
              <TableHeader>
                <TableRow className="hover:bg-[#F6F3FA]">
                  <TableHead className="whitespace-nowrap">Date</TableHead>
                  <TableHead className="whitespace-nowrap">Actor</TableHead>
                  <TableHead className="whitespace-nowrap">Module</TableHead>
                  <TableHead className="whitespace-nowrap">Action</TableHead>
                  <TableHead className="whitespace-nowrap">Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {businessLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-28 text-center text-[#5F5768] text-xs">
                      No activity logs recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  businessLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-[#5F5768] whitespace-nowrap">
                        {formatDate(log.created_at)}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#18121F] whitespace-nowrap">
                        {log.user_name}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          {log.entity_type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-[#18121F]">
                        {log.action}
                      </TableCell>
                      <TableCell className="text-xs text-[#5F5768]">{log.description}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
      </MotionFadeIn>

      {/* MODAL: ADD / EDIT MEMBERSHIP PLAN */}
      <Dialog open={planModalOpen} onOpenChange={setPlanModalOpen}>
        <DialogHeader>
          <DialogTitle>
            {editingPlanId ? "Edit Membership Plan" : "Create Membership Plan"}
          </DialogTitle>
          <DialogDescription>
            Define plan duration and pricing. Grace Period is configured separately for this business.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSavePlan} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Plan Name *</label>
            <Input
              required
              placeholder="e.g. 3 Months Standard Plan"
              value={planForm.name}
              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="plan-duration-value" className="text-xs font-semibold text-[#18121F]">
                Duration *
              </label>
              <div className="flex gap-2">
                <Input
                  id="plan-duration-value"
                  type="number"
                  min={1}
                  max={
                    planDurationUnit === "years"
                      ? 10
                      : planDurationUnit === "months"
                        ? 120
                        : planDurationUnit === "weeks"
                          ? 520
                          : 3650
                  }
                  required
                  value={planDurationValue || ""}
                  onChange={(e) =>
                    handleDurationChange(Number(e.target.value), planDurationUnit)
                  }
                  className="w-24 shrink-0"
                />
                <select
                  aria-label="Duration unit"
                  value={planDurationUnit}
                  onChange={(e) =>
                    handleDurationChange(
                      planDurationValue || 1,
                      e.target.value as PlanDurationUnit
                    )
                  }
                  className="h-10 flex-1 min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-sm text-[#18121F] focus:border-[#9333EA] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
                >
                  <option value="days">Days</option>
                  <option value="weeks">Weeks</option>
                  <option value="months">Months</option>
                  <option value="years">Years</option>
                  <option value="custom">Custom (Days)</option>
                </select>
              </div>
              <p className="text-[11px] text-[#716879]">
                {planDurationUnit === "custom" || planDurationUnit === "days"
                  ? `Exact duration: ${planForm.duration_days || 0} days (1–3,650)`
                  : `Equals ${planForm.duration_days || 0} days`}
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="plan-price" className="text-xs font-semibold text-[#18121F]">
                Price ({getCurrencySymbol(currentBusiness?.currency || "INR")}) *
              </label>
              <Input
                id="plan-price"
                type="number"
                min={1}
                required
                value={planForm.price}
                onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
              />
              <p className="text-[11px] text-[#716879]">
                Currency: {(currentBusiness?.currency || "INR").toUpperCase()}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="plan-description" className="text-xs font-semibold text-[#18121F]">
                Description / Plan Benefits{" "}
                <span className="font-normal text-[#716879]">(optional)</span>
              </label>
              <span
                className={`text-[11px] tabular-nums ${
                  planForm.description.length > 950 ? "text-amber-700 font-medium" : "text-[#716879]"
                }`}
              >
                {planForm.description.length} / 1,000
              </span>
            </div>
            <textarea
              id="plan-description"
              rows={5}
              maxLength={1000}
              placeholder="Describe the services, benefits, facilities, inclusions or terms of this plan."
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              className="w-full min-h-[124px] resize-y rounded-lg border border-[#EAE5EF] bg-white px-3 py-2.5 text-sm leading-relaxed text-[#18121F] placeholder:text-[#9B93A3] transition-colors focus:border-[#9333EA] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
            />
            <p className="text-[11px] text-[#716879]">
              Supports multiple lines, paragraph spacing, and bullet points (- or •).
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPlanModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editingPlanId ? "Save Plan Changes" : "Create Plan"}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
