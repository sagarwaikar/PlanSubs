"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { Business } from "@/types";

interface BusinessScope {
  businessId: string;
  business: Business;
}

const BusinessScopeContext = createContext<BusinessScope | null>(null);

export function BusinessScopeProvider({
  businessId,
  business,
  children,
}: BusinessScope & { children: ReactNode }) {
  return <BusinessScopeContext.Provider value={{ businessId, business }}>{children}</BusinessScopeContext.Provider>;
}

export function useBusinessScope() {
  return useContext(BusinessScopeContext);
}
