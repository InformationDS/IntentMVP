import type { FastifyInstance } from "fastify";
import { HealthResponseSchema } from "@intent-mvp/contracts";

export function registerHealthRoutes(app: FastifyInstance, version: string): void {
  app.get(
    "/api/health",
    {
      schema: {
        response: {
          200: HealthResponseSchema
        }
      }
    },
    () => ({ ok: true, version })
  );
}
