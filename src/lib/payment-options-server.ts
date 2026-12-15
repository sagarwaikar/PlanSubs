import "server-only";

import fs from "node:fs";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import {
  DEFAULT_BUSINESS_PAYMENT_OPTIONS,
  normalizeBusinessPaymentOptions,
  type BusinessPaymentOptions,
} from "@/lib/payment-options";

const PLATFORM_SETTING_KEY = "business_payment_options";
const LOCAL_DIR = path.join(process.cwd(), ".waikora-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "business-payment-options.json");

type PaymentOptionsMap = Record<string, BusinessPaymentOptions>;

function readLocalMap(): PaymentOptionsMap {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const raw = fs.readFileSync(LOCAL_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, Partial<BusinessPaymentOptions>>;
      if (parsed && typeof parsed === "object") {
        const result: PaymentOptionsMap = {};
        for (const [bizId, value] of Object.entries(parsed)) {
          result[bizId] = normalizeBusinessPaymentOptions(value);
        }
        return result;
      }
    }
  } catch {
    // Fall back to defaults
  }
  return {};
}

function writeLocalMap(map: PaymentOptionsMap): void {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(map, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local business payment options:", err);
  }
}

export async function getBusinessPaymentOptionsMap(): Promise<PaymentOptionsMap> {
  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    try {
      const row = await prisma.platformSetting.findUnique({
        where: { key: PLATFORM_SETTING_KEY },
      });
      const raw = row?.value as Record<string, Partial<BusinessPaymentOptions>> | null | undefined;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const result: PaymentOptionsMap = {};
        for (const [bizId, value] of Object.entries(raw)) {
          result[bizId] = normalizeBusinessPaymentOptions(value);
        }
        return result;
      }
      return {};
    } catch {
      return {};
    }
  }
  return readLocalMap();
}

export async function getBusinessPaymentOptions(
  businessId: string
): Promise<BusinessPaymentOptions> {
  const map = await getBusinessPaymentOptionsMap();
  return map[businessId]
    ? normalizeBusinessPaymentOptions(map[businessId])
    : { ...DEFAULT_BUSINESS_PAYMENT_OPTIONS };
}

export async function setBusinessPaymentOptions(
  businessId: string,
  patch: Partial<BusinessPaymentOptions>
): Promise<BusinessPaymentOptions> {
  const map = await getBusinessPaymentOptionsMap();
  const current = map[businessId] || DEFAULT_BUSINESS_PAYMENT_OPTIONS;
  const next = normalizeBusinessPaymentOptions({
    ...current,
    ...patch,
  });
  const updatedMap: PaymentOptionsMap = {
    ...map,
    [businessId]: next,
  };

  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    await prisma.platformSetting.upsert({
      where: { key: PLATFORM_SETTING_KEY },
      update: { value: updatedMap as unknown as Prisma.InputJsonValue },
      create: {
        key: PLATFORM_SETTING_KEY,
        value: updatedMap as unknown as Prisma.InputJsonValue,
      },
    });
  } else {
    writeLocalMap(updatedMap);
  }

  return next;
}
