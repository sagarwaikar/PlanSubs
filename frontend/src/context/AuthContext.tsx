import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AuthBusinessContext,
  AuthMeResponse,
  AuthSessionUser,
  LoginPayload,
  LoginResponse,
} from "@shared/types";
import { apiRequest } from "@/services/api-client";

interface AuthContextValue {
  user: AuthSessionUser | null;
  business: AuthBusinessContext | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<AuthMeResponse | null>({
    queryKey: ["auth-me"],
    queryFn: async () => {
      try {
        return await apiRequest<AuthMeResponse>("/api/auth/me");
      } catch {
        return null;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  const login = async (payload: LoginPayload): Promise<LoginResponse> => {
    const res = await apiRequest<LoginResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    queryClient.setQueryData<AuthMeResponse>(["auth-me"], {
      authenticated: true,
      user: res.user,
      business: res.business,
    });
    return res;
  };

  const logout = async (): Promise<void> => {
    try {
      await apiRequest<{ ok: true }>("/api/auth/logout", { method: "POST" });
    } finally {
      queryClient.setQueryData(["auth-me"], null);
      queryClient.clear();
    }
  };

  const refreshSession = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] });
  };

  return (
    <AuthContext.Provider
      value={{
        user: data?.user ?? null,
        business: data?.business ?? null,
        isLoading,
        isAuthenticated: Boolean(data?.authenticated && data?.user),
        login,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
