import type { AssistantPendingAction } from "./AssistantPage.js";

export interface ConfirmationCardProps {
  action: Extract<AssistantPendingAction, { kind: "confirmation" }>;
  disabled: boolean;
  onDecision: (confirmed: boolean) => void;
}

export function ConfirmationCard({ action, disabled, onDecision }: ConfirmationCardProps) {
  return (
    <section aria-label="待确认操作">
      <h2>{action.title}</h2>
      <p>{action.summary}</p>
      <button type="button" disabled={disabled} onClick={() => onDecision(true)}>
        {action.confirmLabel}
      </button>
      <button type="button" disabled={disabled} onClick={() => onDecision(false)}>
        {action.cancelLabel}
      </button>
    </section>
  );
}
