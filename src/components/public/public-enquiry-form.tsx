"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MotionFadeIn } from "@/components/ui/motion-primitives";
import {
  DEFAULT_ENQUIRY_FORM_CONFIG,
  type PublicWebsiteEnquiryFormConfig,
} from "@/lib/public-website";

interface PublicEnquiryFormProps {
  username?: string;
  slug?: string;
  options?: string[];
  formConfig?: PublicWebsiteEnquiryFormConfig;
}

export default function PublicEnquiryForm({
  username,
  slug,
  options = [],
  formConfig,
}: PublicEnquiryFormProps) {
  const emailEnabled = formConfig?.email_enabled === true;
  const interestedEnabled = formConfig?.interested_in_enabled !== false;
  const messageEnabled = formConfig?.message_enabled !== false;
  const submitLabel =
    (formConfig?.submit_label || "").trim() || DEFAULT_ENQUIRY_FORM_CONFIG.submit_label;
  const effectiveOptions =
    Array.isArray(formConfig?.interested_in_options)
      ? formConfig.interested_in_options
      : options;

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [interestedIn, setInterestedIn] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // Honeypot spam trap
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitted) return;

    setError("");
    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanEmail = email.trim();

    if (cleanName.length < 2) {
      setError("Please enter your full name.");
      return;
    }
    const phoneDigits = cleanPhone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      setError("Please enter a valid mobile number (at least 10 digits).");
      return;
    }
    if (emailEnabled && cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/public/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username || undefined,
          slug: slug || username || "",
          fullName: cleanName,
          phone: cleanPhone,
          email: emailEnabled ? cleanEmail : undefined,
          interestedIn: interestedEnabled ? interestedIn : undefined,
          message: messageEnabled ? message.trim() : undefined,
          website,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error || "Unable to submit your enquiry. Please try again.");
        setBusy(false);
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Network error. Please check your connection and try again.");
      setBusy(false);
    }
  }

  if (submitted) {
    return (
      <MotionFadeIn>
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-center space-y-2.5"
        >
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-emerald-950">Enquiry Submitted 🎉</h2>
          <p className="text-sm text-emerald-900 leading-relaxed">
            Thank you! Your enquiry has been submitted successfully. Our team will contact you soon.
          </p>
        </div>
      </MotionFadeIn>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
        >
          {error}
        </p>
      )}

      {/* 1. Full Name – Always Required */}
      <div className="space-y-1.5">
        <label htmlFor="enquiry-name" className="block text-sm font-medium text-[#18121F]">
          Full Name <span className="text-rose-600">*</span>
        </label>
        <Input
          id="enquiry-name"
          required
          minLength={2}
          maxLength={100}
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Enter your full name"
          className="h-11 rounded-lg border-[#EAE5EF] text-sm"
        />
      </div>

      {/* 2. Mobile Number – Always Required */}
      <div className="space-y-1.5">
        <label htmlFor="enquiry-phone" className="block text-sm font-medium text-[#18121F]">
          Mobile Number <span className="text-rose-600">*</span>
        </label>
        <Input
          id="enquiry-phone"
          required
          type="tel"
          minLength={10}
          maxLength={24}
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="e.g. 98765 43210"
          className="h-11 rounded-lg border-[#EAE5EF] text-sm"
        />
      </div>

      {/* 3. Email – Optional (Configurable) */}
      {emailEnabled && (
        <div className="space-y-1.5">
          <label htmlFor="enquiry-email" className="block text-sm font-medium text-[#18121F]">
            Email <span className="text-xs font-normal text-[#5F5768]">(Optional)</span>
          </label>
          <Input
            id="enquiry-email"
            type="email"
            maxLength={160}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-11 rounded-lg border-[#EAE5EF] text-sm"
          />
        </div>
      )}

      {/* 4. Interested In – Optional Dropdown (Business-Specific Options) */}
      {interestedEnabled && effectiveOptions.length > 0 && (
        <div className="space-y-1.5">
          <label htmlFor="enquiry-interest" className="block text-sm font-medium text-[#18121F]">
            Interested In <span className="text-xs font-normal text-[#5F5768]">(Optional)</span>
          </label>
          <select
            id="enquiry-interest"
            value={interestedIn}
            onChange={(e) => setInterestedIn(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm text-[#18121F] outline-none transition focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
          >
            <option value="">Select an option</option>
            {effectiveOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 5. Message – Optional (Configurable) */}
      {messageEnabled && (
        <div className="space-y-1.5">
          <label htmlFor="enquiry-message" className="block text-sm font-medium text-[#18121F]">
            Message <span className="text-xs font-normal text-[#5F5768]">(Optional)</span>
          </label>
          <textarea
            id="enquiry-message"
            rows={3}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Enter your message"
            className="w-full resize-y rounded-lg border border-[#EAE5EF] bg-white px-3 py-2.5 text-sm text-[#18121F] outline-none placeholder:text-[#9b93a3] transition focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
          />
        </div>
      )}

      {/* Honeypot field for basic spam protection */}
      <div aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
        <label htmlFor="enquiry-website">
          Website
          <input
            id="enquiry-website"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>

      <Button
        type="submit"
        disabled={busy}
        className="h-11 w-full rounded-lg text-sm font-semibold shadow-sm disabled:opacity-60"
      >
        {busy ? "Submitting…" : submitLabel}
      </Button>
    </form>
  );
}
