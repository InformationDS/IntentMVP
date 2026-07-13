import { approvedIntentNames, type IntentExecutor } from "@intent-mvp/contracts";

type RegisteredIntentName = (typeof approvedIntentNames)[number];

export type ExecutorRegistry = ReadonlyMap<RegisteredIntentName, IntentExecutor>;

export function createExecutorRegistry(executors: Record<RegisteredIntentName, IntentExecutor>): ExecutorRegistry {
  const registry: Map<RegisteredIntentName, IntentExecutor> = new Map();
  for (const intent of approvedIntentNames) registry.set(intent, executors[intent]);
  for (const intent of approvedIntentNames) {
    if (!registry.has(intent)) throw new Error(`Missing executor: ${intent}`);
  }
  return registry;
}
