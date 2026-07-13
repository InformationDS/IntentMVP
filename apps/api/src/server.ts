import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, openDatabase } from "@intent-mvp/database";
import { buildApp } from "./app.js";
import { createContainer } from "./container.js";

const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));
const dataDirectory = process.env.INTENT_MVP_DATA_DIR ?? join(repositoryRoot, "data");
mkdirSync(dataDirectory, { recursive: true });
const db = openDatabase(join(dataDirectory, "intent-mvp.sqlite"));
migrate(db);
const app = buildApp({
  version: process.env.npm_package_version ?? "dev",
  container: createContainer({ db, knowledgeBaseRoot: join(repositoryRoot, "docs", "intent-kb"), secretsPath: join(dataDirectory, "secrets", "llm.json") })
});
const port = Number(process.env.PORT ?? 3000);
await app.listen({ host: "127.0.0.1", port });

async function shutdown() {
  await app.close();
  db.close();
}

process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
