import { Download, MessageSquare, Printer, Share2, X } from "lucide-react";
import { toast } from "sonner";
import type { PaymentReceiptRecord } from "@shared/types/receipts";

interface PaymentReceiptModalProps {
  receipt: PaymentReceiptRecord | null;
  onClose: () => void;
}

export function PaymentReceiptModal({ receipt, onClose }: PaymentReceiptModalProps) {
  if (!receipt) return null;

  const s = receipt.snapshot;
  const pdfUrl = `/api/business/receipts/${receipt.id}/pdf`;

  const handleDownloadPdf = () => {
    const link = document.createElement("a");
    link.href = pdfUrl;
    link.download = `Receipt-${s.receiptNumber}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handlePrint = () => {
    const win = window.open(pdfUrl, "_blank", "noopener,noreferrer");
    if (!win) {
      toast.error("Please allow popups to print the A5 receipt PDF.");
      return;
    }
    win.focus();
  };

  const handleNativeShare = async () => {
    try {
      const response = await fetch(pdfUrl, { credentials: "include" });
      if (!response.ok) throw new Error("Could not fetch receipt PDF");
      const blob = await response.blob();
      const file = new File([blob], `Receipt-${s.receiptNumber}.pdf`, {
        type: "application/pdf",
      });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Payment Receipt ${s.receiptNumber}`,
          text: `Payment receipt for ₹${s.amountReceived.toLocaleString("en-IN")} at ${s.branding.businessName}.`,
          files: [file],
        });
        return;
      }

      // Honest fallback when browser does not support native file sharing
      handleDownloadPdf();
      toast.info("Downloaded A5 PDF (native file sharing is not supported on this browser).");
    } catch {
      handleDownloadPdf();
    }
  };

  const handleWhatsApp = () => {
    const phoneDigits = s.memberPhone.replace(/\D/g, "").slice(-10);
    const msg = [
      `Hi ${s.memberName},`,
      `Payment Receipt: *${s.receiptNumber}*`,
      `Business: ${s.branding.businessName}`,
      `Plan: ${s.planName}`,
      `Amount Received: ₹${s.amountReceived.toLocaleString("en-IN")} (${s.paymentMethod})`,
      `Remaining Balance: ₹${s.remainingBalance.toLocaleString("en-IN")}`,
      `Date: ${s.paymentDate}`,
      s.branding.footerMessage,
    ].join("\n");
    window.open(
      `https://wa.me/91${phoneDigits}?text=${encodeURIComponent(msg)}`,
      "_blank",
      "noopener,noreferrer"
    );
    toast.info("WhatsApp opened. Note: attach the downloaded A5 PDF manually if needed.");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden">
        {/* Branded A5 Header Preview */}
        <div
          style={{ backgroundColor: s.branding.brandColor || "#581C87" }}
          className="px-6 py-5 text-white flex items-start justify-between gap-4"
        >
          <div className="min-w-0">
            <h2 className="text-base font-bold truncate">{s.branding.businessName}</h2>
            <p className="text-[11px] text-white/80 truncate">
              {[s.branding.phone, s.branding.email].filter(Boolean).join(" • ")}
            </p>
            {s.branding.address && (
              <p className="text-[11px] text-white/75 truncate">{s.branding.address}</p>
            )}
          </div>
          <div className="text-right shrink-0 flex items-start gap-2">
            <div>
              <div className="text-xs font-bold tracking-wide">PAYMENT RECEIPT</div>
              <div className="text-[11px] font-mono text-white/85">{s.receiptNumber}</div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt"
              className="rounded-lg p-1 text-white/80 hover:bg-white/15 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#716879] border-b border-[#EAE5EF] pb-3">
            <span>Receipt Date: {s.receiptDate}</span>
            <span>Payment Date: {s.paymentDate}</span>
          </div>

          <dl className="space-y-2 text-xs">
            {[
              ["Member", `${s.memberName} (${s.memberCode})`],
              ["Mobile", s.memberPhone],
              ["Membership Plan", s.planName],
              ["Payment Method", s.paymentMethod],
              ["Reference", s.transactionRef],
            ].map(([label, val]) => (
              <div key={label} className="flex items-center justify-between gap-4">
                <dt className="text-[#716879]">{label}</dt>
                <dd className="font-semibold text-[#18121F] text-right">{val}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-xl border border-[#EAE5EF] bg-[#FAF7FC] p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#581C87]">Amount Received</span>
              <span className="text-lg font-bold tabular-nums text-emerald-700">
                ₹{s.amountReceived.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#716879]">Remaining Balance</span>
              <span
                className={`font-semibold tabular-nums ${
                  s.remainingBalance > 0 ? "text-rose-700" : "text-emerald-700"
                }`}
              >
                {s.remainingBalance > 0
                  ? `₹${s.remainingBalance.toLocaleString("en-IN")}`
                  : "Cleared (₹0)"}
              </span>
            </div>
            <div className="pt-1 text-[11px] text-[#716879] border-t border-[#EAE5EF]">
              <strong>In words:</strong> {s.amountInWords}
            </div>
          </div>

          <p className="text-[11px] text-center text-[#716879]">
            {s.branding.footerMessage} · A5 Portrait PDF (148 × 210 mm)
          </p>

          {/* 4 Honest Receipt Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#EAE5EF] bg-white text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#581C87] text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> A5 PDF
            </button>
            <button
              type="button"
              onClick={handleWhatsApp}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
            </button>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#EAE5EF] bg-white text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" /> Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
