"use client";

import React, { useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QRCodeCanvas } from "@/components/ui/qr-code";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { Check, Copy, ExternalLink, MoreHorizontal, Printer, QrCode, ShieldAlert } from "lucide-react";

const subscribeEmpty = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => "";

interface QrAttendancePosterCardProps {
  businessName: string;
  qrToken: string;
  onRegenerate?: () => Promise<void>;
  variant?: "card" | "modal";
}

export function QrAttendancePosterCard({
  businessName,
  qrToken,
  onRegenerate,
  variant = "card",
}: QrAttendancePosterCardProps) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const origin = useSyncExternalStore(subscribeEmpty, getClientOrigin, getServerOrigin);

  if (!qrToken) return null;

  const checkInPath = `/a/${qrToken}`;
  const checkInUrl = origin ? `${origin}${checkInPath}` : checkInPath;
  const resolveAbsoluteUrl = () =>
    typeof window !== "undefined" ? `${window.location.origin}${checkInPath}` : checkInUrl;

  const handleCopy = () => {
    void navigator.clipboard.writeText(resolveAbsoluteUrl());
    setCopied(true);
    toast.success("Check-in link copied");
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintPoster = async () => {
    const win = window.open("", "_blank", "width=620,height=780");
    if (!win) return;

    let qrDataUrl = "";
    try {
      qrDataUrl = await QRCode.toDataURL(resolveAbsoluteUrl(), {
        width: 320,
        margin: 2,
        color: { dark: "#18121F", light: "#FFFFFF" },
      });
    } catch {
      win.close();
      return;
    }

    const doc = win.document;
    doc.open();
    doc.write("<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>");
    doc.close();

    doc.title = `${businessName} - Member QR Check-In Poster`;
    const style = doc.createElement("style");
    style.textContent = `
      body { font-family: Inter, system-ui, sans-serif; margin: 0; padding: 40px; text-align: center; color: #18121F; }
      .card { max-width: 460px; margin: 0 auto; border: 2px solid #581C87; border-radius: 20px; padding: 36px 28px; }
      .badge { display: inline-block; background: #F3EFF7; color: #581C87; font-weight: 700; font-size: 12px; padding: 6px 14px; border-radius: 999px; letter-spacing: 0.08em; text-transform: uppercase; }
      h1 { margin: 16px 0 6px; font-size: 26px; word-break: break-word; }
      p { color: #716879; font-size: 14px; margin: 0 0 22px; }
      img { width: 260px; height: 260px; border: 1px solid #EAE5EF; border-radius: 12px; padding: 10px; }
      .steps { text-align: left; background: #FAFAFC; border: 1px solid #EAE5EF; border-radius: 12px; padding: 14px 18px; margin-top: 22px; font-size: 13px; line-height: 1.6; }
      .steps ol { margin: 6px 0 0 18px; padding: 0; }
      .footer { margin-top: 24px; font-size: 11px; color: #716879; }
    `;
    doc.head.appendChild(style);

    const card = doc.createElement("div");
    card.className = "card";

    const badge = doc.createElement("div");
    badge.className = "badge";
    badge.textContent = "Member Attendance Check-In";

    const heading = doc.createElement("h1");
    heading.textContent = businessName;

    const subtitle = doc.createElement("p");
    subtitle.textContent = "Scan this QR code with your phone camera to mark today's attendance.";

    const img = doc.createElement("img");
    img.src = qrDataUrl;
    img.alt = "QR Check-In Code";

    const steps = doc.createElement("div");
    steps.className = "steps";
    const stepsTitle = doc.createElement("strong");
    stepsTitle.textContent = "How to check in:";
    const list = doc.createElement("ol");
    for (const stepText of [
      "Scan the QR code above.",
      "Enter your registered mobile number.",
      "Enter the last 4 digits of your registered mobile number and tap Check In Now.",
    ]) {
      const li = doc.createElement("li");
      li.textContent = stepText;
      list.appendChild(li);
    }
    steps.append(stepsTitle, list);

    const footer = doc.createElement("div");
    footer.className = "footer";
    footer.textContent = "Powered by MemSubs";

    card.append(badge, heading, subtitle, img, steps, footer);
    doc.body.appendChild(card);

    win.focus();
    win.setTimeout(() => win.print(), 200);
  };

  const handleConfirmRegenerate = async () => {
    if (!onRegenerate) return;
    setRegenerating(true);
    try {
      await onRegenerate();
      setConfirmRegenOpen(false);
      toast.success("QR code regenerated", "The previous check-in link is now invalid.");
    } catch {
      toast.error("Could not regenerate QR code", "Please try again.");
    } finally {
      setRegenerating(false);
    }
  };

  const bodyContent = (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
        <div className="rounded-2xl border border-[var(--brand-soft-border,#E5DAF1)] bg-[var(--brand-soft,#FAFAFC)] p-4 shrink-0 flex flex-col items-center gap-2">
          <div className="rounded-xl bg-white p-2.5 shadow-xs border border-[#EAE5EF]">
            <QRCodeCanvas text={checkInUrl} size={160} />
          </div>
          <span className="text-[11px] font-semibold text-[var(--brand-primary,#581C87)] max-w-[168px] truncate">
            {businessName}
          </span>
        </div>

        <div className="flex-1 min-w-0 w-full space-y-3.5">
          {variant === "modal" && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18121F]">
                Unique Member Check-In URL
              </span>
              <Badge className="text-[10px] bg-[var(--brand-soft,#F3EFF7)] text-[var(--brand-primary,#581C87)] border border-[var(--brand-soft-border,#E5DAF1)] shrink-0">
                Enabled by Super Admin
              </Badge>
            </div>
          )}

          <div>
            {variant !== "modal" && (
              <div className="text-xs font-semibold text-[#18121F] mb-1">
                Unique Member Check-In URL
              </div>
            )}
            <div className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-xs font-mono text-[#18121F] break-all select-all">
              {checkInUrl}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCopy}
              className="text-xs gap-1.5"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? "Copied Link" : "Copy Link"}
            </Button>

            <a
              href={checkInUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center rounded-lg border border-[#EAE5EF] bg-white px-3 h-8 text-xs font-medium text-[#18121F] hover:bg-[#FAFAFC] transition gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open Check-In Page
            </a>

            <Button
              type="button"
              size="sm"
              onClick={handlePrintPoster}
              className="text-xs gap-1.5 bg-[var(--brand-primary,#581C87)] hover:bg-[var(--brand-primary-hover,#3B0764)] text-white"
            >
              <Printer className="w-3.5 h-3.5" /> Print Desk Poster
            </Button>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Members verify check-in using their registered mobile number, 4-digit PIN, and live GPS location within 100 metres of your configured business coordinates. Regenerate the QR code immediately if a link is leaked.
            </span>
          </div>

          {onRegenerate && (
            <div className="pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setConfirmRegenOpen(true)}
                disabled={regenerating}
                className="text-xs gap-1.5 text-[var(--memsubs-muted,#5F5768)] hover:text-[#18121F]"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />{" "}
                {regenerating ? "Regenerating…" : "QR security actions"}
              </Button>
            </div>
          )}
          <ConfirmDialog
            open={confirmRegenOpen}
            onOpenChange={setConfirmRegenOpen}
            title="Regenerate Attendance QR?"
            description="The current check-in link and printed desk poster will stop working immediately. You will need to print the new QR poster."
            confirmLabel="Regenerate QR"
            destructive
            loading={regenerating}
            onConfirm={handleConfirmRegenerate}
          />
        </div>
      </div>
    </div>
  );

  if (variant === "modal") {
    return bodyContent;
  }

  return (
    <Card className="border-[var(--brand-soft-border,#E5DAF1)] bg-white">
      <CardHeader className="p-5 pb-3 flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[var(--brand-primary,#581C87)]" />
            QR Attendance Check-In Desk Poster
          </CardTitle>
          <CardDescription className="text-xs text-[#716879]">
            Print and place this QR code at your reception desk so active members can self check-in.
          </CardDescription>
        </div>
        <Badge className="text-[10px] bg-[var(--brand-soft,#F3EFF7)] text-[var(--brand-primary,#581C87)] border border-[var(--brand-soft-border,#E5DAF1)] shrink-0">
          Enabled by Super Admin
        </Badge>
      </CardHeader>
      <CardContent className="p-5 pt-2">{bodyContent}</CardContent>
    </Card>
  );
}
