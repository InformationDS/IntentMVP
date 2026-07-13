import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export interface IntentKnowledgeBase {
  routingRules: string;
  outputSchema: string;
  safetyPolicy: string;
  sharedRules: string;
  timePolicy: string;
  intentDocument: string | null;
}

export function loadIntentKb(rootDir: string, intent: string): IntentKnowledgeBase {
  const root = realpathSync(rootDir);
  if (!isSafeIntentDocumentName(intent)) {
    throw new Error("Invalid intent knowledge-base document");
  }

  return {
    routingRules: readKnowledgeBaseFile(root, "references/routing-rules.md"),
    outputSchema: readKnowledgeBaseFile(root, "references/output-schema.md"),
    safetyPolicy: readKnowledgeBaseFile(root, "references/safety-policy.md"),
    sharedRules: readKnowledgeBaseFile(root, "references/shared-rules.md"),
    timePolicy: readKnowledgeBaseFile(root, "references/time-policy.md"),
    intentDocument: readOptionalIntentDocument(root, intent)
  };
}

function isSafeIntentDocumentName(intent: string): boolean {
  return /^[a-z_]+$/.test(intent);
}

function readOptionalIntentDocument(root: string, intent: string): string | null {
  try {
    return readKnowledgeBaseFile(root, `intents/${intent}.md`);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

function readKnowledgeBaseFile(root: string, relativePath: string): string {
  const requested = resolve(root, relativePath);
  const fromRoot = relative(root, requested);
  if (fromRoot === "" || isAbsolute(fromRoot) || fromRoot === ".." || fromRoot.startsWith(`..${sep}`)) {
    throw new Error("Invalid intent knowledge-base document");
  }

  const resolved = realpathSync(requested);
  const resolvedFromRoot = relative(root, resolved);
  if (isAbsolute(resolvedFromRoot) || resolvedFromRoot === ".." || resolvedFromRoot.startsWith(`..${sep}`)) {
    throw new Error("Invalid intent knowledge-base document");
  }
  return readFileSync(resolved, "utf8");
}

function isMissingFile(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error
    && (error as { code?: unknown }).code === "ENOENT";
}
