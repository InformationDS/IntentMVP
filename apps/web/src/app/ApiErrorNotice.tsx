import type { ApiError } from "../api/client.js";

export interface ApiErrorNoticeProps {
  error: ApiError;
}

export function ApiErrorNotice({ error }: ApiErrorNoticeProps) {
  return <p role="alert">{error.userMessage}</p>;
}
