import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export interface SecretStore {
  read(): string | undefined;
  write(apiKey: string): void;
  clear(): void;
}

export interface FileSecretStoreOptions {
  rename?: (from: string, to: string) => void;
}

export class InMemorySecretStore implements SecretStore {
  constructor(private apiKey?: string) {}

  read(): string | undefined {
    return this.apiKey;
  }

  write(apiKey: string): void {
    this.apiKey = apiKey;
  }

  clear(): void {
    this.apiKey = undefined;
  }
}

export class FileSecretStore implements SecretStore {
  constructor(
    private readonly filePath = join("data", "secrets", "llm.json"),
    private readonly options: FileSecretStoreOptions = {}
  ) {}

  read(): string | undefined {
    if (!existsSync(this.filePath)) return undefined;
    const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as { apiKey?: unknown };
    return typeof parsed.apiKey === "string" && parsed.apiKey.length > 0 ? parsed.apiKey : undefined;
  }

  write(apiKey: string): void {
    const parent = dirname(this.filePath);
    mkdirSync(parent, { recursive: true });
    const temporaryPath = join(parent, `.${randomUUID()}.tmp`);
    try {
      writeFileSync(temporaryPath, JSON.stringify({ apiKey }), "utf8");
      (this.options.rename ?? renameSync)(temporaryPath, this.filePath);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
  }

  clear(): void {
    rmSync(this.filePath, { force: true });
  }
}
