export interface DomainError {
  code: string;
  message: string;
  retryable: boolean;
}

export function domainError(code: string, message: string, retryable = false): DomainError {
  return { code, message, retryable };
}
