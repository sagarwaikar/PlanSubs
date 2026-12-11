"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { AttendanceStatus, Member, MembershipStatus } from "@/types";

const memberStatusClassNames: Record<string, string> = {
  active: "border-emerald-200 bg-emerald-50 text-emerald-800",
  upcoming: "border-blue-200 bg-blue-50 text-blue-800",
  expiring_soon: "border-orange-200 bg-orange-50 text-orange-800",
  grace_period: "border-amber-200 bg-amber-50 text-amber-800",
  paused: "border-purple-200 bg-purple-50 text-purple-800",
  expired: "border-red-200 bg-red-50 text-red-800",
  inactive: "border-neutral-200 bg-neutral-100 text-neutral-700",
  renewed: "border-[#EAE5EF] bg-[#F3EFF7] text-[#716879]",
};

export function getMemberStatusBadgeClassName(status: string) {
  return memberStatusClassNames[status] || "border-neutral-200 bg-neutral-50 text-neutral-700";
}

export function MemberStatusBadge({
  status,
  className,
}: {
  status: Member["status"] | MembershipStatus | string;
  className?: string;
}) {
  const label =
    status === "expiring_soon"
      ? "Expiring Soon"
      : status === "grace_period"
        ? "Grace Period"
        : status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");

  return (
    <Badge
      variant="outline"
      className={`${getMemberStatusBadgeClassName(status)} ${className || ""}`}
    >
      {label}
    </Badge>
  );
}

export function AttendanceStatusBadge({
  status,
  className,
}: {
  status: AttendanceStatus;
  className?: string;
}) {
  switch (status) {
    case "present":
      return (
        <Badge variant="success" className={className}>
          Present
        </Badge>
      );
    case "late":
      return (
        <Badge variant="warning" className={className}>
          Late
        </Badge>
      );
    case "absent":
      return (
        <Badge variant="destructive" className={className}>
          Absent
        </Badge>
      );
    case "leave":
      return (
        <Badge variant="info" className={className}>
          Leave
        </Badge>
      );
  }
}

export function MemberAvatar({
  fullName,
  photoUrl,
  size = "md",
  className = "",
  onImageError,
}: {
  fullName: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  onImageError?: () => void;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const initials = fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  const sizeClass =
    size === "xl"
      ? "h-20 w-20 sm:h-[88px] sm:w-[88px] text-2xl rounded-2xl"
      : size === "lg"
        ? "h-16 w-16 text-xl rounded-2xl"
        : size === "sm"
          ? "h-8 w-8 text-xs rounded-lg"
          : "h-11 w-11 text-sm rounded-xl";

  const trimmedPhoto = photoUrl?.trim() || "";
  const canRenderImage = Boolean(trimmedPhoto && failedSrc !== trimmedPhoto);

  if (canRenderImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={trimmedPhoto}
        alt={fullName}
        onError={() => {
          setFailedSrc(trimmedPhoto);
          onImageError?.();
        }}
        className={`${sizeClass} object-cover border border-[#EAE5EF] bg-[#F3EFF7] shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} flex items-center justify-center bg-[#F3EFF7] text-[#581C87] font-bold border border-[#E4D8F3] shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      {initials || "M"}
    </div>
  );
}
