import "server-only";

/**
 * Legacy Supabase admin client stub.
 *
 * MemSubs has completed its migration from Supabase PostgreSQL/Auth to MySQL + Prisma ORM.
 * `@supabase/supabase-js` has been removed from dependencies; this helper always returns `null`
 * so legacy fallback paths remain inactive and TypeScript stays strictly typed without any
 * Supabase SDK dependency.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = any;

export type LegacyQueryResult<T = AnyRow[]> =
  | { data: T; error: null; count?: number | null }
  | { data: null; error: { code?: string; message?: string }; count?: number | null };

export interface LegacyQueryBuilder extends PromiseLike<LegacyQueryResult<AnyRow[]>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  select(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  insert(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  update(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  upsert(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  eq(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  neq(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  in(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  is(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  not(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ilike(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  or(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gte(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lte(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gt(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lt(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  order(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  limit(...args: any[]): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  range(...args: any[]): LegacyQueryBuilder;
  maybeSingle(): Promise<LegacyQueryResult<AnyRow | null>>;
  single(): Promise<LegacyQueryResult<AnyRow>>;
}

export interface LegacyAdminClient {
  from(table: string): LegacyQueryBuilder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc(fn: string, params?: Record<string, unknown>): Promise<LegacyQueryResult<any>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: { admin: Record<string, (...args: any[]) => Promise<any>> };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  storage: { from(bucket: string): Record<string, (...args: any[]) => Promise<any>> };
}

export function createSupabaseAdminClient(): LegacyAdminClient | null {
  return null;
}
