import { createBrowserClient } from "@supabase/ssr";

export function createClient(options: { rememberMe?: boolean } = {}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  if (typeof options.rememberMe === "boolean") {
    const expires = options.rememberMe ? `; Max-Age=${400 * 24 * 60 * 60}` : "";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `waikora-remember=${options.rememberMe ? "1" : "0"}; Path=/; SameSite=Lax${expires}${secure}`;
  }
  const rememberMe = options.rememberMe ?? document.cookie.split("; ").includes("waikora-remember=1");
  return createBrowserClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: {
      // Keep this preference in sync with the server clients and proxy.
      maxAge: rememberMe ? 400 * 24 * 60 * 60 : undefined,
      secure: window.location.protocol === "https:",
    },
  });
}
