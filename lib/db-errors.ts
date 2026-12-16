/** Postgres error codes for a table or a column that doesn't exist. */
const UNDEFINED = ["42P01", "42703"];

/** True when a query used a table or column the database doesn't have yet, which `pnpm db:setup` adds. */
export function needsSetup(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && UNDEFINED.includes(String(error.code));
}
