import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

// Load root .env.local then .env (without overriding existing process.env)
const rootDir = path.resolve(__dirname, "../../..");
dotenv.config({ path: path.join(rootDir, ".env.local") });
dotenv.config({ path: path.join(rootDir, ".env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().optional(),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
  APP_ORIGIN: z.string().optional(),
  MEMSUBS_SESSION_SECRET: z.string().optional(),
  MEMSUBS_RATE_LIMIT_SALT: z.string().optional(),
  MEMSUBS_UPLOAD_DIR: z.string().optional(),
  MEMSUBS_ENABLE_DEMO_AUTH: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  isProduction: parsed.data.NODE_ENV === "production",
  hasDatabaseUrl: Boolean(parsed.data.DATABASE_URL?.trim()),
  allowedOrigins: Array.from(
    new Set(
      [
        parsed.data.FRONTEND_ORIGIN,
        parsed.data.NEXT_PUBLIC_APP_URL,
        parsed.data.APP_ORIGIN,
        "http://localhost:5173",
        "http://localhost:3000",
      ].filter((v): v is string => Boolean(v && v.trim()))
    )
  ),
};
