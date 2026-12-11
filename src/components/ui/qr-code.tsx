"use client";

import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Copy, Check, Download, QrCode as QrIcon } from "lucide-react";

interface QRCodeCanvasProps {
  text: string;
  size?: number;
  label?: string;
  amount?: number;
  upiId?: string;
  showDownload?: boolean;
  downloadFileName?: string;
  compact?: boolean;
}

export function QRCodeCanvas({
  text,
  size = 200,
  label,
  amount,
  upiId,
  showDownload = false,
  downloadFileName = "waikora-qr.png",
  compact = false,
}: QRCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (canvasRef.current && text) {
      QRCode.toCanvas(
        canvasRef.current,
        text,
        {
          width: size,
          margin: 2,
          color: {
            dark: "#18121F",
            light: "#ffffff",
          },
        },
        (error) => {
          if (error) console.error("QR Code generation error:", error);
        }
      );
    }
  }, [text, size]);

  const copyUPIString = () => {
    if (!upiId) return;
    void navigator.clipboard.writeText(upiId);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = downloadFileName;
    link.click();
  };

  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? "p-1" : "p-4 bg-white rounded-xl border border-[#EAE5EF]"
      }`}
    >
      {amount !== undefined && (
        <div className="mb-3 text-center">
          <span className="text-[11px] uppercase tracking-wider text-[#716879] font-semibold">
            Amount Payable
          </span>
          <div
            style={{ color: "var(--brand-primary, #581C87)" }}
            className="text-2xl font-extrabold tracking-tight"
          >
            ₹{Math.max(0, amount).toLocaleString("en-IN")}
          </div>
        </div>
      )}

      <div
        style={{ borderColor: "var(--brand-soft-border, #E5DAF1)" }}
        className="p-2.5 bg-white rounded-xl border shadow-2xs"
      >
        <canvas ref={canvasRef} className="block rounded-md" />
      </div>

      {label && (
        <p className="mt-2.5 text-xs font-semibold text-[#18121F] max-w-[260px] truncate">
          {label}
        </p>
      )}

      {upiId && (
        <div className="mt-2.5 flex items-center justify-between gap-2 px-3 py-1.5 bg-[#FAFAFC] rounded-lg border border-[#EAE5EF] text-xs w-full max-w-[250px]">
          <span className="truncate font-mono font-medium text-[#18121F]">{upiId}</span>
          <button
            type="button"
            onClick={copyUPIString}
            className="p-1 hover:bg-[#F3EFF7] rounded text-[#581C87] transition flex items-center gap-1 cursor-pointer shrink-0"
            title="Copy UPI ID"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      )}

      {upiId && (
        <div className="mt-2.5 text-[11px] text-[#716879] flex items-center gap-1.5">
          <QrIcon className="w-3.5 h-3.5 text-[#9333EA] shrink-0" />
          <span>Works with GPay, PhonePe, Paytm & BHIM</span>
        </div>
      )}

      {showDownload && (
        <button
          type="button"
          onClick={handleDownload}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-1.5 text-xs font-medium text-[#581C87] hover:bg-[#F3EFF7] transition cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Download QR PNG
        </button>
      )}
    </div>
  );
}
