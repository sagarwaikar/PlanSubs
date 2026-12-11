"use client";

import React, { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import Papa from "papaparse";
import { useDataStore } from "@/lib/use-store";
import { formatCurrency, formatDate } from "@/lib/utils";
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
  Lock,
  Palette,
  MapPin,
} from "lucide-react";
import type { Business, BusinessCategory, MembershipPlan } from "@/types";
import { PublicEnquirySettingsCard } from "@/components/settings/public-enquiry-settings-card";
import { BusinessBrandingPanel } from "@/components/settings/business-branding-panel";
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
import { createClient } from "@/lib/supabase/client";
import { COMMON_TIMEZONES, DEFAULT_BUSINESS_TIMEZONE } from "@/lib/attendance-utils";
import { QR_ATTENDANCE_ALLOWED_RADIUS_METRES } from "@/lib/attendance-gps";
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
    businessPayments,
    businessLeads,
    businessPlans,
    businessTemplates,
    businessLogs,
    updateBusinessSettings,
    addMembershipPlan,
    updateMembershipPlan,
    updateTemplate,
  } = useDataStore();

  const validUrlTab =
    initialTabParam &&
    (VALID_SETTINGS_TABS as readonly string[]).includes(initialTabParam) &&
    (initialTabParam !== "grace-period" || currentBusiness?.grace_period_enabled === true)
      ? initialTabParam
      : null;
  const [manualTabSelection, setManualTabSelection] = useState<{
    urlParam: string | null;
    tab: string;
  } | null>(null);
  const activeTab =
    (manualTabSelection && manualTabSelection.urlParam === initialTabParam
      ? manualTabSelection.tab
      : null) ??
    validUrlTab ??
    "profile";
  const [regeneratedQrToken, setRegeneratedQrToken] = useState<string | null>(null);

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
        setDraftLatInput(String(lat));
        setDraftLngInput(String(lng));
        setProfileForm((current) => ({
          ...current,
          attendance_latitude: lat,
          attendance_longitude: lng,
          attendance_location_accuracy_m: acc,
          attendance_location_address: current.attendance_location_address || "",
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
      attendance_location_address:
        location.address !== undefined ? location.address : current.attendance_location_address,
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
    if (password.length < 8) {
      setAccountMessage("Use a strong password of at least 8 characters.");
      return;
    }
    if (password !== passwordConfirm) {
      setAccountMessage("Passwords do not match.");
      return;
    }
    const supabase = createClient();
    if (!supabase) {
      setAccountMessage(
        "Password change requires Supabase Auth. In local demo mode, Super Admin can reset business passwords."
      );
      return;
    }
    setPasswordBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setPasswordBusy(false);
    if (error) {
      setAccountMessage(error.message);
      return;
    }
    setPassword("");
    setPasswordConfirm("");
    setAccountMessage("Password updated successfully.");
  }

  const openCreatePlan = () => {
    setEditingPlanId(null);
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

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planForm.name.trim() || planForm.price <= 0) {
      alert("Please provide a valid plan name and price.");
      return;
    }
    if (editingPlanId) {
      updateMembershipPlan(editingPlanId, planForm);
    } else {
      addMembershipPlan(planForm);
    }
    setPlanModalOpen(false);
  };

  const handleSaveTemplate = () => {
    if (!activeTemplate) return;
    updateTemplate(activeTemplate.id, templateContent);
    setTemplateSaved(true);
    window.setTimeout(() => setTemplateSaved(false), 2500);
  };

  const downloadCsv = (rows: Record<string, unknown>[], filename: string) => {
    const safeRows = rows.map((row) => {
      const sanitized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        const str = v === null || v === undefined ? "" : String(v);
        sanitized[k] = /^[\s]*[=+\-@|\t\r\n]/.test(str) && str.trim().length > 0 ? `'${str}` : v;
      }
      return sanitized;
    });
    const csv = "\uFEFF" + Papa.unparse(safeRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Business Settings</h1>
        <p className="text-sm text-[#716879] mt-0.5">
          Manage your business profile, brand colour theme, UPI payments, plans, templates, and activity logs.
        </p>
      </div>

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
          <TabsTrigger value="plans">Membership Plans</TabsTrigger>
          <TabsTrigger value="membership-pause">Membership Pause</TabsTrigger>
          {currentBusiness?.grace_period_enabled === true && (
            <TabsTrigger value="grace-period">Grace Period</TabsTrigger>
          )}
          <TabsTrigger value="templates">Templates & Public Form</TabsTrigger>
          <TabsTrigger value="account">Account & Logs</TabsTrigger>
        </TabsList>

        {/* ============================================================== */}
        {/* TAB 1: BUSINESS PROFILE & PAYMENT SETTINGS */}
        {/* ============================================================== */}
        <TabsContent value="profile" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <Card className="lg:col-span-2 border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F]">
                  Business Details & Direct UPI Configuration
                </CardTitle>
                <CardDescription className="text-xs text-[#716879]">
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

                  <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#18121F]">Social Media Links</h3>
                      <p className="mt-1 text-[11px] text-[#716879]">These links appear on your public enquiry page. Leave a field empty to hide that icon.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1"><label className="text-xs font-semibold text-[#18121F]">Instagram Profile URL</label><Input type="url" placeholder="https://instagram.com/…" value={profileForm.instagram_url} onChange={(e) => setProfileForm({ ...profileForm, instagram_url: e.target.value })} /></div>
                      <div className="space-y-1"><label className="text-xs font-semibold text-[#18121F]">Facebook Page URL</label><Input type="url" placeholder="https://facebook.com/…" value={profileForm.facebook_url} onChange={(e) => setProfileForm({ ...profileForm, facebook_url: e.target.value })} /></div>
                      <div className="space-y-1"><label className="text-xs font-semibold text-[#18121F]">Google Business Profile URL</label><Input type="url" placeholder="https://maps.google.com/…" value={profileForm.google_business_url} onChange={(e) => setProfileForm({ ...profileForm, google_business_url: e.target.value })} /></div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#D9C9E8] bg-[#FAF7FC] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18121F]">
                          <MapPin className="h-4 w-4 text-[#581C87]" /> QR Attendance Location
                        </div>
                        <p className="mt-1 text-[11px] text-[#716879]">
                          Configure the gym entrance via Map or Manual Coordinates (or optional device GPS). QR check-in requires verified GPS within {QR_ATTENDANCE_ALLOWED_RADIUS_METRES} metres.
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
                                <div className="text-[#716879] truncate">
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
                              className="text-xs text-[#716879]"
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                        <p className="text-[11px] text-[#716879]">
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

                  {/* Direct UPI Config */}
                  <div className="pt-3 border-t border-[#EAE5EF] space-y-3">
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
                          placeholder="e.g. mygym@icici"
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
                          <p className="text-[11px] text-[#716879]">Upload a static merchant QR for collection screens. Replace or remove it anytime.</p>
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
                  </div>

                  {/* Read-Only Attendance Access Status */}
                  <div className="pt-3 border-t border-[#EAE5EF]">
                    <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#18121F] flex items-center gap-1.5">
                          <Clock
                            className="w-3.5 h-3.5"
                            style={{ color: "var(--brand-primary, #581C87)" }}
                          />
                          Attendance Access (Super Admin Managed)
                        </div>
                        <span className="text-[11px] text-[#716879]">
                          Contact WAIKORA support to adjust Manual or QR Attendance permissions.
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge
                          variant={
                            currentBusiness?.attendance_enabled !== false ? "success" : "secondary"
                          }
                          className="text-[10px]"
                        >
                          {currentBusiness?.attendance_enabled !== false ? "Enabled" : "Disabled"}
                        </Badge>
                        {currentBusiness?.attendance_enabled !== false && (
                          <>
                            <Badge variant="secondary" className="text-[10px]">
                              Manual:{" "}
                              {currentBusiness?.manual_attendance_enabled !== false ? "On" : "Off"}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              QR: {currentBusiness?.qr_attendance_enabled ? "On" : "Off"}
                            </Badge>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {profileError && (
                    <p role="alert" className="text-xs text-rose-700 font-medium">{profileError}</p>
                  )}

                  <div className="flex items-center gap-3 pt-1">
                    <Button type="submit" size="sm" className="gap-1.5">
                      <Save className="w-3.5 h-3.5" /> Save Profile & UPI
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

            {/* Live UPI QR Preview */}
            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-4 pb-1 text-center">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-[#716879]">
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
                  <p className="py-8 text-center text-xs text-[#716879]">Upload a static merchant QR to preview it here.</p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* QR Attendance Desk Poster (only when Super Admin enables QR Attendance) */}
          {currentBusiness?.attendance_enabled !== false &&
            currentBusiness?.qr_attendance_enabled &&
            (regeneratedQrToken || currentBusiness?.attendance_qr_token) ? (
              <QrAttendancePosterCard
                businessName={currentBusiness.name}
                qrToken={regeneratedQrToken || currentBusiness.attendance_qr_token || ""}
                onRegenerate={async () => {
                  try {
                    await handleRegenerateAttendanceQr();
                  } catch (error) {
                    setProfileError(error instanceof Error ? error.message : "Could not regenerate the attendance QR.");
                  }
                }}
              />
            ) : (
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs text-[#716879]">
                QR Attendance Desk Poster and <span className="font-semibold text-[#18121F]">Show Desk QR</span> are currently hidden because{" "}
                {currentBusiness?.attendance_enabled === false
                  ? "Attendance is disabled"
                  : "QR Check-In is turned off"}{" "}
                by your Super Admin.
              </div>
            )}
        </TabsContent>

        <TabsContent value="membership-pause" className="space-y-4">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-bold text-[#18121F]">
                Membership Pause
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Pause an active membership temporarily. The expiry date is extended by the actual paused days when staff resume it.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              {currentBusiness?.membership_pause_enabled !== true ? (
                <div className="rounded-xl bg-[#FAFAFC] p-4 text-sm text-[#716879]">
                  Membership Pause is not available for this business. Contact your platform administrator.
                </div>
              ) : (
                <form onSubmit={handleSavePauseSettings} className="space-y-5">
                  <label className="flex items-start gap-3 rounded-xl bg-[#FAFAFC] p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pauseSettings.enabled}
                      onChange={(event) =>
                        setPauseSettings((current) => ({
                          ...current,
                          enabled: event.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 accent-[#581C87]"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[#18121F]">
                        Enable membership pauses for this business
                      </span>
                      <span className="mt-0.5 block text-xs text-[#716879]">
                        Staff can pause and resume memberships from a member profile.
                      </span>
                    </span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Maximum days per pause
                      </label>
                      <Input
                        type="number"
                        min={1}
                        required
                        value={pauseSettings.max_days_per_pause}
                        onChange={(event) =>
                          setPauseSettings((current) => ({
                            ...current,
                            max_days_per_pause: Number(event.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Maximum total paused days
                      </label>
                      <Input
                        type="number"
                        min={pauseSettings.max_days_per_pause}
                        required
                        value={pauseSettings.max_total_days_per_membership}
                        onChange={(event) =>
                          setPauseSettings((current) => ({
                            ...current,
                            max_total_days_per_membership: Number(event.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Maximum pauses per membership
                      </label>
                      <Input
                        type="number"
                        min={1}
                        required
                        value={pauseSettings.max_pauses_per_membership}
                        onChange={(event) =>
                          setPauseSettings((current) => ({
                            ...current,
                            max_pauses_per_membership: Number(event.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-3 text-xs font-medium text-[#342A3E]">
                    <input
                      type="checkbox"
                      checked={pauseSettings.reason_required}
                      onChange={(event) =>
                        setPauseSettings((current) => ({
                          ...current,
                          reason_required: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#581C87]"
                    />
                    Require staff to enter a reason
                  </label>

                  <p className="text-[11px] text-[#716879]">
                    Staff can pause a membership within the limits configured here. Resume dates must be valid calendar dates.
                    Member self-service and approval requests are not included.
                  </p>
                  {pauseSettingsError && (
                    <p role="alert" className="text-xs text-rose-700">
                      {pauseSettingsError}
                    </p>
                  )}
                  <div className="flex items-center gap-3">
                    <Button type="submit" size="sm" disabled={pauseSettingsSaving}>
                      {pauseSettingsSaving ? "Saving…" : "Save Pause Settings"}
                    </Button>
                    {pauseSettingsSaved && (
                      <span role="status" className="text-xs font-semibold text-emerald-700">
                        Settings saved
                      </span>
                    )}
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {currentBusiness?.grace_period_enabled === true && (
          <TabsContent value="grace-period" className="space-y-4">
            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F]">
                  Grace Period
                </CardTitle>
                <CardDescription className="text-xs text-[#716879]">
                  Set the renewal window for membership cycles created after this feature was enabled. The original expiry date is never changed.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2">
                <form onSubmit={handleSaveGraceSettings} className="max-w-md space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#18121F]" htmlFor="grace-period-days">
                      Grace Period duration (calendar days)
                    </label>
                    <Input
                      id="grace-period-days"
                      type="number"
                      min={1}
                      max={90}
                      step={1}
                      required
                      value={gracePeriodDays}
                      onChange={(event) => setGracePeriodDays(Number(event.target.value))}
                    />
                    <p className="text-[11px] text-[#716879]">
                      Choose a value from 1 to 90 days. This applies only to new membership cycles.
                    </p>
                  </div>
                  {graceSettingsError && (
                    <p role="alert" className="text-xs font-medium text-rose-700">
                      {graceSettingsError}
                    </p>
                  )}
                  <div className="flex items-center gap-3">
                    <Button type="submit" size="sm" disabled={graceSettingsSaving}>
                      <Save className="w-3.5 h-3.5" />
                      {graceSettingsSaving ? "Saving..." : "Save Grace Period"}
                    </Button>
                    {graceSettingsSaved && (
                      <span role="status" className="text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                        Saved
                      </span>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>
          </TabsContent>
        )}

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
        {/* TAB 3: MEMBERSHIP PLANS (WITH EDIT & ARCHIVE) */}
        {/* ============================================================== */}
        <TabsContent value="plans" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#18121F]">Membership Plans</h3>
              <p className="text-xs text-[#716879]">
                Create, edit, or archive plans. Archived plans stay intact in existing member history.
              </p>
            </div>
            <Button size="sm" onClick={openCreatePlan} className="text-xs gap-1.5 self-start">
              <Plus className="w-3.5 h-3.5" /> Add New Plan
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {businessPlans.map((plan) => (
              <Card
                key={plan.id}
                className={`border-[#EAE5EF] bg-white flex flex-col justify-between ${
                  !plan.is_active ? "opacity-75" : ""
                }`}
              >
                <CardHeader className="p-5 pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm font-bold text-[#18121F]">{plan.name}</CardTitle>
                    <Badge
                      variant={plan.is_active ? "success" : "secondary"}
                      className="text-[10px] shrink-0"
                    >
                      {plan.is_active ? "Active" : "Archived"}
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-[#716879]">
                    {plan.description || "Standard membership pass"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 pt-2 space-y-3 text-xs">
                  <div
                    style={{ color: "var(--brand-primary, #581C87)" }}
                    className="text-2xl font-bold"
                  >
                    {formatCurrency(plan.price)}
                  </div>
                  <div className="space-y-1 pt-2 border-t border-[#EAE5EF]">
                    <div className="flex items-center justify-between text-[#716879]">
                      <span>Duration</span>
                      <strong className="text-[#18121F]">{plan.duration_days} Days</strong>
                    </div>
                  </div>
                  <div className="pt-2 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditPlan(plan)}
                      className="flex-1 h-8 text-xs gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        updateMembershipPlan(plan.id, { is_active: !plan.is_active })
                      }
                      className="h-8 px-2.5 text-xs gap-1 text-[#716879]"
                      title={plan.is_active ? "Archive plan" : "Reactivate plan"}
                    >
                      {plan.is_active ? (
                        <>
                          <Archive className="w-3 h-3" /> Archive
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-3 h-3" /> Restore
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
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
                <CardDescription className="text-xs text-[#716879]">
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
                    <span className="text-[11px] text-[#716879]">Tokens auto-filled</span>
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
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-[#716879]">
                  WhatsApp Preview
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-1">
                <div className="p-3 bg-[#e5ddd5] rounded-xl text-[#18121F] text-xs leading-relaxed">
                  <div className="bg-white p-3 rounded-lg rounded-tl-none shadow-xs text-[11px] space-y-1">
                    <p className="whitespace-pre-wrap">
                      {templateContent
                        .replace("{member_name}", "Rahul")
                        .replace("{plan_name}", "Monthly Gym Access")
                        .replace("{business_name}", currentBusiness?.name || "Elite Fitness")
                        .replace("{expiry_date}", "15 Nov 2026")
                        .replace("{pending_amount}", "₹1,800")
                        .replace("{upi_id}", currentBusiness?.upi_id || "elite@oksbi")}
                    </p>
                    <span className="text-[9px] text-[#716879] block text-right">10:30 AM ✓✓</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <PublicEnquirySettingsCard
            onDescriptionSync={(nextDescription) =>
              setProfileForm((prev) => ({ ...prev, business_description: nextDescription }))
            }
          />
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
                <CardDescription className="text-xs text-[#716879]">
                  Update your workspace password (minimum 8 characters).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-5 pt-1">
                <div className="text-xs text-[#716879]">
                  Account email:{" "}
                  <span className="font-semibold text-[#18121F]">
                    {profileForm.email || "Managed by Super Admin"}
                  </span>
                </div>
                <form onSubmit={changePassword} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  Quick Data Exports (CSV)
                </CardTitle>
                <CardDescription className="text-xs text-[#716879]">
                  Download clean backups of your business records anytime.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-1 space-y-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full justify-between text-xs h-9"
                  onClick={() =>
                    downloadCsv(
                      businessMembers.map((m) => ({
                        Code: m.member_code,
                        Name: m.full_name,
                        Phone: m.phone,
                        Status: m.status,
                        Plan: m.current_membership?.plan_name || "",
                        Balance: m.current_membership?.balance_amount || 0,
                      })),
                      `members-backup.csv`
                    )
                  }
                >
                  <span>Export Members Directory ({businessMembers.length})</span>
                  <Download className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full justify-between text-xs h-9"
                  onClick={() =>
                    downloadCsv(
                      businessPayments.map((p) => ({
                        Date: p.paid_at,
                        Member: p.member_name || "",
                        Plan: p.plan_name || "",
                        Amount: p.amount,
                        Mode: p.payment_mode,
                        Reference: p.transaction_ref || "",
                      })),
                      `payments-backup.csv`
                    )
                  }
                >
                  <span>Export Payment Ledger ({businessPayments.length})</span>
                  <Download className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full justify-between text-xs h-9"
                  onClick={() =>
                    downloadCsv(
                      businessLeads.map((l) => ({
                        Name: l.full_name,
                        Phone: l.phone,
                        Source: l.source,
                        Status: l.status,
                        Notes: l.notes || "",
                      })),
                      `leads-backup.csv`
                    )
                  }
                >
                  <span>Export Leads ({businessLeads.length})</span>
                  <Download className="w-3.5 h-3.5" />
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-[#18121F]">
                  Import &amp; Export History + Sample Templates
                </CardTitle>
                <CardDescription className="text-xs text-[#716879]">
                  Audit trail of bulk imports (with error reports), Excel/CSV exports, and downloadable templates.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a href="/api/business/imports/template?type=members&format=xlsx" download>
                  <Button type="button" size="sm" variant="outline" className="text-xs h-8 gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Members Template
                  </Button>
                </a>
                <a href="/api/business/imports/template?type=leads&format=xlsx" download>
                  <Button type="button" size="sm" variant="outline" className="text-xs h-8 gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Leads Template
                  </Button>
                </a>
                <a href="/api/business/imports/template?type=member_payments&format=xlsx" download>
                  <Button type="button" size="sm" variant="outline" className="text-xs h-8 gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Payments Template
                  </Button>
                </a>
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
              <p className="text-xs text-[#716879]">
                Chronological audit trail of actions taken inside your centre.
              </p>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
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
                    <TableCell colSpan={5} className="h-28 text-center text-[#716879] text-xs">
                      No activity logs recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  businessLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-[#716879] whitespace-nowrap">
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
                      <TableCell className="text-xs text-[#716879]">{log.description}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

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
              placeholder="e.g. 6 Months Semi-Annual Pass"
              value={planForm.name}
              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Duration (Days) *</label>
              <Input
                type="number"
                min={1}
                required
                value={planForm.duration_days}
                onChange={(e) =>
                  setPlanForm({ ...planForm, duration_days: Number(e.target.value) })
                }
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Price (₹) *</label>
              <Input
                type="number"
                min={1}
                required
                value={planForm.price}
                onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Description</label>
            <Input
              placeholder="e.g. Includes full locker and fitness assessment"
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
            />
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
