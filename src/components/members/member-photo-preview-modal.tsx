"use client";

import React, { useEffect, useState } from "react";
import { ImageOff, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MemberStatusBadge } from "@/components/members/member-status-badge";
import type { Member } from "@/types";

interface MemberPhotoPreviewModalProps {
  open: boolean;
  onClose: () => void;
  photoUrl: string;
  memberName: string;
  memberCode: string;
  memberStatus: Member["status"];
}

export function MemberPhotoPreviewModal({
  open,
  onClose,
  photoUrl,
  memberName,
  memberCode,
  memberStatus,
}: MemberPhotoPreviewModalProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || !photoUrl.trim()) return null;

  const loadFailed = failedSrc === photoUrl;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Profile photo of ${memberName}`}
    >
      {/* Dark translucent backdrop — clicking outside closes preview & blocks background interaction */}
      <div
        className="fixed inset-0 bg-[#18121F]/75 backdrop-blur-xs transition-opacity animate-in fade-in duration-150"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Lightbox container */}
      <div
        className="relative z-10 w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl border border-[#EAE5EF] bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Identification Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#EAE5EF] bg-white shrink-0">
          <div className="min-w-0 flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-bold text-[#18121F] truncate">
              {memberName}
            </h2>
            <Badge variant="secondary" className="font-mono text-[11px] shrink-0">
              {memberCode}
            </Badge>
            <MemberStatusBadge status={memberStatus} className="shrink-0" />
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo preview"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#EAE5EF] bg-white text-[#716879] hover:bg-[#F3EFF7] hover:text-[#18121F] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A855F7]/40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full-aspect-ratio Image Frame (object-contain, never crops face) */}
        <div className="flex-1 min-h-0 flex items-center justify-center bg-[#F8F6FA] p-4 sm:p-6 overflow-auto">
          {loadFailed ? (
            <div className="py-12 px-6 text-center space-y-2">
              <div className="mx-auto w-12 h-12 rounded-full bg-[#F3EFF7] text-[#716879] flex items-center justify-center">
                <ImageOff className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-[#18121F]">
                Unable to load profile photo
              </p>
              <p className="text-xs text-[#716879]">
                Please upload a fresh JPG, PNG, or WebP photo under Personal Details.
              </p>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl}
              alt={`${memberName} (${memberCode})`}
              onError={() => setFailedSrc(photoUrl)}
              className="max-h-[70vh] max-w-full w-auto h-auto object-contain rounded-xl shadow-sm bg-white"
            />
          )}
        </div>

        {/* Subtle footer hint */}
        <div className="px-4 py-2.5 sm:px-5 border-t border-[#EAE5EF] bg-white flex items-center justify-between text-[11px] text-[#716879] shrink-0">
          <span>Reception Identity Preview • Original aspect ratio</span>
          <span className="hidden sm:inline">Press Esc or click outside to close</span>
        </div>
      </div>
    </div>
  );
}
