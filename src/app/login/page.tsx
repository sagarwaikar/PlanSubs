import { Suspense } from "react";
import { isDevAuthEnabled } from "@/lib/dev-auth";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  const demoAuthEnabled = isDevAuthEnabled();
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#FAFAFC]" aria-label="Loading sign in" />}>
      <LoginForm demoAuthEnabled={demoAuthEnabled} />
    </Suspense>
  );
}
