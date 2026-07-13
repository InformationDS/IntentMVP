import Type from "typebox";

export const ErrorResponseSchema = Type.Object({
  code: Type.String(),
  message: Type.String(),
  retryable: Type.Boolean(),
  suggested_action: Type.Optional(Type.String()),
  details: Type.Record(Type.String(), Type.Unknown())
});
export type ErrorResponse = Type.Static<typeof ErrorResponseSchema>;

export const HealthResponseSchema = Type.Object({
  ok: Type.Literal(true),
  version: Type.String()
});
export type HealthResponse = Type.Static<typeof HealthResponseSchema>;
