"use client";

import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QRCodeCanvas } from "@/components/ui/qr-code";
import { formatAttendanceTime } from "@/lib/attendance-utils";
import { QR_ATTENDANCE_MAX_ACCURACY_METRES } from "@/lib/attendance-gps";
import { CheckCircle2, AlertCircle, Loader2, ShieldCheck, Clock, MapPin, Smartphone } from "lucide-react";
import { MotionFadeIn } from "@/components/ui/motion-primitives";

const subscribeEmpty = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => "";

interface QrCheckInFormProps {
  qrToken: string;
  businessName: string;
  timezone: string;
}

function AlwaysVisibleQrSection({
  qrToken,
  businessName,
}: {
  qrToken: string;
  businessName: string;
}) {
  const origin = useSyncExternalStore(subscribeEmpty, getClientOrigin, getServerOrigin);
  const checkInPath = `/a/${qrToken}`;
  const checkInUrl = origin ? `${origin}${checkInPath}` : checkInPath;

  return (
    <div className="pt-5 mt-5 border-t border-[#EAE5EF] flex flex-col items-center text-center space-y-2.5">
      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18121F]">
        <Smartphone className="w-3.5 h-3.5" style={{ color: "var(--brand-primary, #581C87)" }} />
        <span>Scan on your phone to check in</span>
      </div>
      <QRCodeCanvas text={checkInUrl} size={156} compact />
      <p className="text-[11px] text-[#716879] max-w-xs">
        Point your smartphone camera at this QR code to open the {businessName} attendance check-in page with mobile GPS.
      </p>
    </div>
  );
}

export function QrCheckInForm({ qrToken, businessName, timezone }: QrCheckInFormProps) {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [gpsError, setGpsError] = useState("");
  const [gpsReading, setGpsReading] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);

  const [result, setResult] = useState<
    | { type: "success"; memberName: string; checkInTime: string; attendanceDate: string }
    | { type: "duplicate"; memberName?: string | null; message: string }
    | { type: "error"; message: string }
    | null
  >(null);

  const requestGps = useCallback(() => {
    setGpsStatus("loading");
    setGpsError("");
    setGpsReading(null);
    if (!navigator.geolocation) {
      setGpsStatus("error");
      setGpsError("GPS location is unavailable on this browser or device.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const reading = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };
        if (!Number.isFinite(reading.latitude) || !Number.isFinite(reading.longitude) || !Number.isFinite(reading.accuracy)) {
          setGpsStatus("error");
          setGpsError("GPS location is unavailable. Please try again.");
          return;
        }
        if (reading.accuracy > QR_ATTENDANCE_MAX_ACCURACY_METRES) {
          setGpsStatus("error");
          setGpsError(
            `GPS accuracy is insufficient (${Math.round(reading.accuracy)} m; must be within ${QR_ATTENDANCE_MAX_ACCURACY_METRES} m). Please move near the entrance or outdoors and try again.`
          );
          return;
        }
        setGpsReading(reading);
        setGpsStatus("ready");
      },
      (error) => {
        setGpsStatus("error");
        setGpsError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission denied. Please enable location access for this site to check in."
            : error.code === error.POSITION_UNAVAILABLE
              ? "GPS location is unavailable right now. Please enable device location services and try again."
              : error.code === error.TIMEOUT
                ? "Location request timed out. Please move outdoors or near the entrance and try again."
                : "Unable to retrieve your location. Please try again."
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      requestGps();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [requestGps]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResult(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/public/attendance/qr-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qrToken,
          phone,
          pin,
          website,
          latitude: gpsReading?.latitude,
          longitude: gpsReading?.longitude,
          accuracy: gpsReading?.accuracy,
        }),
      });
      const data = await res.json();

      if (res.ok && data?.ok) {
        setResult({
          type: "success",
          memberName: data.memberName,
          checkInTime: data.checkInTime,
          attendanceDate: data.attendanceDate,
        });
        setPhone("");
        setPin("");
        return;
      }

      if (res.status === 409 && data?.alreadyCheckedIn) {
        setResult({
          type: "duplicate",
          memberName: data.memberName,
          message: data.error || "You have already checked in today.",
        });
        return;
      }

      setResult({
        type: "error",
        message: data?.error || "Could not complete check-in. Please verify your details.",
      });
    } catch {
      setResult({
        type: "error",
        message: "Network error. Please try again.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (result?.type === "success") {
    return (
      <div>
        <MotionFadeIn>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-center space-y-3">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-emerald-950">Check-In Confirmed! 🎉</h2>
              <p className="text-xs text-emerald-800 mt-1">
                Welcome, <strong>{result.memberName}</strong>. Your attendance at{" "}
                <strong>{businessName}</strong> has been recorded.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-900">
              <Clock className="w-3.5 h-3.5 text-emerald-600" />
              {formatAttendanceTime(result.checkInTime, timezone)} • {result.attendanceDate}
            </div>
            <div className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setResult(null);
                  requestGps();
                }}
                className="text-xs"
              >
                Check in another member
              </Button>
            </div>
          </div>
        </MotionFadeIn>
        <AlwaysVisibleQrSection qrToken={qrToken} businessName={businessName} />
      </div>
    );
  }

  if (gpsStatus !== "ready" || !gpsReading) {
    return (
      <div>
        <div className="space-y-4">
          <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 text-center space-y-2">
            {gpsStatus === "loading" ? (
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#581C87]" />
            ) : (
              <MapPin className="mx-auto h-8 w-8 text-rose-600" />
            )}
            <h2 className="text-sm font-bold text-[#18121F]">
              {gpsStatus === "loading" ? "Verifying your location..." : "Location verification required"}
            </h2>
            <p className="text-xs text-[#5F5768]">
              QR attendance requires location permission and an accurate reading from within the business area.
            </p>
            {gpsError && <p role="alert" className="text-xs font-medium text-rose-700">{gpsError}</p>}
          </div>
          {gpsStatus === "error" && (
            <Button type="button" variant="outline" onClick={requestGps} className="w-full text-xs">
              Try Location Again
            </Button>
          )}
        </div>
        <AlwaysVisibleQrSection qrToken={qrToken} businessName={businessName} />
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={handleSubmit} className="space-y-4">
      {result?.type === "duplicate" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              {result.memberName ? `${result.memberName} — ` : ""}Already Checked In
            </div>
            <p className="mt-0.5">{result.message}</p>
          </div>
        </div>
      )}

      {result?.type === "error" && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{result.message}</span>
        </div>
      )}

      <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
        <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> Location verified</span>
        <span>Accuracy {Math.round(gpsReading.accuracy)} m</span>
      </div>

      {/* Hidden honeypot */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        className="hidden"
        aria-hidden="true"
      />

      <div className="space-y-1.5">
        <label htmlFor="qr-phone" className="text-xs font-semibold text-[#18121F] block">
          Registered Mobile Number *
        </label>
        <Input
          id="qr-phone"
          type="tel"
          inputMode="tel"
          required
          placeholder="e.g. 98765 00001"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="h-11 text-sm border-[#EAE5EF]"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="qr-pin" className="text-xs font-semibold text-[#18121F] block">
          Last 4 digits of mobile number *
        </label>
        <Input
          id="qr-pin"
          type="text"
          inputMode="numeric"
          maxLength={4}
          required
          autoComplete="off"
          placeholder="4-digit PIN (last 4 digits of mobile)"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          className="h-11 text-sm border-[#EAE5EF]"
        />
        <p className="text-[11px] text-[#716879]">
          Enter the last 4 digits of your registered mobile number to verify check-in.
        </p>
      </div>

      <Button
        type="submit"
        disabled={submitting}
        className="w-full h-11 text-sm font-semibold"
      >
        {submitting ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Checking In...
          </>
        ) : (
          "Check In Now"
        )}
      </Button>

      <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#716879] pt-1">
        <ShieldCheck className="w-3.5 h-3.5" style={{ color: "var(--brand-primary, #581C87)" }} />
        <span>Verified against active {businessName} memberships</span>
      </div>
      </form>
      <AlwaysVisibleQrSection qrToken={qrToken} businessName={businessName} />
    </div>
  );
}
