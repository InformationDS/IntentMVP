import type Type from "typebox";
import Schema from "typebox/schema";
import { ErrorResponseSchema, type ErrorResponse } from "@intent-mvp/contracts";

const SAFE_REQUEST_ERROR = "暂时无法完成请求，请稍后重试。";

export interface ApiErrorOptions {
  code: string;
  retryable: boolean;
  userMessage: string;
  diagnosticMessage?: string | undefined;
}

export class ApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly userMessage: string;
  readonly diagnosticMessage: string | undefined;

  constructor(options: ApiErrorOptions) {
    super(options.userMessage);
    this.name = "ApiError";
    this.code = options.code;
    this.retryable = options.retryable;
    this.userMessage = options.userMessage;
    this.diagnosticMessage = options.diagnosticMessage;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
}

export interface ApiClient {
  get<TSchema extends Type.TSchema>(path: string, schema: TSchema): Promise<Type.Static<TSchema>>;
  post<TSchema extends Type.TSchema>(path: string, body: unknown, schema: TSchema): Promise<Type.Static<TSchema>>;
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

function parseSuccess<TSchema extends Type.TSchema>(body: unknown, schema: TSchema): Type.Static<TSchema> {
  if (!Schema.Check(schema, body)) {
    throw new ApiError({
      code: "INVALID_RESPONSE",
      retryable: true,
      userMessage: SAFE_REQUEST_ERROR
    });
  }

  return body as Type.Static<TSchema>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const requestFetch = options.fetch ?? globalThis.fetch;

  return {
    get: <TSchema extends Type.TSchema>(path: string, schema: TSchema) => request(path, schema),
    post: <TSchema extends Type.TSchema>(path: string, body: unknown, schema: TSchema) => request(path, schema, { method: "POST", body: JSON.stringify(body) })
  };

  async function request<TSchema extends Type.TSchema>(path: string, schema: TSchema, init: RequestInit = {}): Promise<Type.Static<TSchema>> {
      let response: Response;
      try {
        response = await requestFetch(joinUrl(options.baseUrl, path), {
          ...init, headers: { accept: "application/json", ...(init.body === undefined ? {} : { "content-type": "application/json" }) }
        });
      } catch {
        throw new ApiError({
          code: "NETWORK_ERROR",
          retryable: true,
          userMessage: SAFE_REQUEST_ERROR
        });
      }

      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        const error = Schema.Check(ErrorResponseSchema, body)
          ? (body as ErrorResponse)
          : undefined;
        throw new ApiError({
          code: error?.code ?? "REQUEST_FAILED",
          retryable: error?.retryable ?? response.status >= 500,
          userMessage: SAFE_REQUEST_ERROR,
          diagnosticMessage: error?.message
        });
      }

      return parseSuccess(body, schema);
  }
}

export const apiClient = createApiClient({ baseUrl: "/api" });
