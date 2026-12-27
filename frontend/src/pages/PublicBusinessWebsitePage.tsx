import { useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CheckCircle2, Mail, MapPin, Phone, Send, Sparkles } from "lucide-react";
import type { PublicWebsiteData } from "@shared/types/birthdays-public";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function PublicBusinessWebsitePage() {
  const { username } = useParams<{ username: string }>();
  const [form, setForm] = useState({ fullName: "", phone: "", email: "", message: "" });
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["public-website", username],
    queryFn: () =>
      apiRequest<{ website: PublicWebsiteData }>(
        `/api/public/website/${encodeURIComponent(username || "")}`
      ),
    enabled: Boolean(username),
    retry: false,
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/public/website/${encodeURIComponent(username || "")}/enquiry`, {
        method: "POST",
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      setSubmitted(true);
      setErrorMsg(null);
      setForm({ fullName: "", phone: "", email: "", message: "" });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Could not submit enquiry.");
    },
  });

  if (isLoading) {
    return (
      <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
        <div className="h-10 w-10 rounded-full border-2 border-[#581C87] border-t-transparent animate-spin" />
      </main>
    );
  }

  if (isError || !data?.website) {
    return (
      <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-2 rounded-2xl border border-[#EAE5EF] bg-white p-8">
          <h1 className="text-xl font-bold text-[#18121F]">Page Not Found</h1>
          <p className="text-sm text-[#716879]">
            This business website is either unpublished or does not exist.
          </p>
        </div>
      </main>
    );
  }

  const site = data.website;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitMutation.mutate();
  };

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-[#18121F]">
      {/* Header */}
      <header className="border-b border-[#EAE5EF] bg-white sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-[#581C87] text-white font-bold text-sm flex items-center justify-center">
              {site.businessName.slice(0, 2).toUpperCase()}
            </span>
            <span className="font-bold text-base truncate">{site.businessName}</span>
          </div>
          <a
            href="#enquiry"
            className="rounded-xl bg-[#581C87] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B0764]"
          >
            Enquire Now
          </a>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-gradient-to-br from-[#241238] via-[#3B0764] to-[#581C87] text-white py-16 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto space-y-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
            <Sparkles className="h-3.5 w-3.5 text-[#A855F7]" /> {site.category}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{site.businessName}</h1>
          <p className="text-sm sm:text-base text-white/80 max-w-2xl">{site.about}</p>
        </div>
      </section>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-12">
        {/* Plans / Services */}
        {site.plans.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold">Membership Plans &amp; Programs</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {site.plans.map((p) => (
                <div key={p.id} className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-2">
                  <div className="text-base font-bold text-[#18121F]">{p.name}</div>
                  <div className="text-2xl font-extrabold text-[#581C87] tabular-nums">
                    ₹{p.price.toLocaleString("en-IN")}
                    <span className="text-xs font-normal text-[#716879]"> / {p.durationDays} days</span>
                  </div>
                  {p.description && <p className="text-xs text-[#716879]">{p.description}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Contact & Enquiry Form */}
        <section id="enquiry" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-4">
            <h2 className="text-lg font-bold">Contact &amp; Location</h2>
            <div className="space-y-3 text-sm text-[#716879]">
              <div className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 text-[#581C87]" /> {site.phone}
              </div>
              {site.email && (
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-[#581C87]" /> {site.email}
                </div>
              )}
              {site.address && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 text-[#581C87] mt-0.5 shrink-0" /> {site.address}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-4">
            <h2 className="text-lg font-bold">Send an Enquiry</h2>
            {submitted ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <span>Thank you! Our team will contact you shortly.</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <input
                  required
                  placeholder="Your Full Name *"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  required
                  placeholder="Mobile Number *"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email (Optional)"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <textarea
                  rows={3}
                  placeholder="Which plan or timing are you interested in?"
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  className="w-full rounded-xl border border-[#EAE5EF] p-3 text-sm"
                />
                {errorMsg && <p className="text-xs font-medium text-rose-700">{errorMsg}</p>}
                <button
                  type="submit"
                  disabled={submitMutation.isPending}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#581C87] text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitMutation.isPending ? "Submitting..." : "Submit Enquiry"}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#EAE5EF] bg-white py-6 text-center text-xs text-[#716879]">
        © {new Date().getFullYear()} {site.businessName} · Powered by MemSubs
      </footer>
    </div>
  );
}
