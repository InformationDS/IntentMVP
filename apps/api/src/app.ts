import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { registerHealthRoutes } from "./routes/health.js";

export interface AppDependencies {
  version: string;
  logger?: FastifyBaseLogger | false;
}

export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: dependencies.logger ?? false });
  registerHealthRoutes(app, dependencies.version);
  return app;
}
