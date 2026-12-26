import type { Metadata } from "next";
import { Toaster } from "sonner";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://memsubs.plansubs.com"),
  title: "MemSubs | Membership management made simple",
  description: "Manage members, payments and renewals in one place with MemSubs — membership management software for gyms, classes, libraries and growing businesses.",
  alternates: { canonical: "https://memsubs.plansubs.com/" },
  openGraph: {
    title: "MemSubs | Membership management made simple",
    description: "Manage members, payments and renewals in one place.",
    url: "https://memsubs.plansubs.com/",
    siteName: "MemSubs",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "MemSubs | Membership management made simple",
    description: "Manage members, payments and renewals in one place.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <ToastProvider>
          {children}
          <Toaster richColors position="top-right" closeButton />
        </ToastProvider>
      </body>
    </html>
  );
}
