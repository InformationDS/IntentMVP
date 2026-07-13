import { join } from "node:path";

let suffix = 0;

export function createTempDatabasePath(testName: string): string {
  suffix += 1;
  const safeName = testName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const directory = process.env.TEMP ?? process.env.TMP ?? ".";
  return join(directory, `intent-mvp-${safeName || "test"}-${String(suffix).padStart(3, "0")}.sqlite`);
}
