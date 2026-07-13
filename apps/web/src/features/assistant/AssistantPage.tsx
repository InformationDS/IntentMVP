import { useEffect, useState } from "react";
import { ConfirmationCard } from "./ConfirmationCard.js";

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface AssistantResourceLink {
  href: string;
  label: string;
}

export interface AssistantAction {
  id: string;
  label: string;
  kind: "send_message" | "navigate";
  value?: string;
  href?: string;
}

export interface AssistantOutcome {
  kind: "completed" | "clarification" | "confirmation" | "rejected" | "failed" | "expired" | "unsupported";
  message: string;
  resource?: AssistantResourceLink;
  actions?: AssistantAction[];
}

export type AssistantPendingAction =
  | {
    id: string;
    kind: "confirmation";
    title: string;
    summary: string;
    confirmLabel: string;
    cancelLabel: string;
  }
  | {
    id: string;
    kind: "ambiguous_target";
    title: string;
    choices: Array<{ id: string; label: string; value: string }>;
  };

export interface AssistantConversation {
  messages: AssistantMessage[];
  pendingAction?: AssistantPendingAction;
  outcome?: AssistantOutcome;
}

export interface AssistantConversationResult {
  messages?: AssistantMessage[];
  pendingAction?: AssistantPendingAction;
  outcome?: AssistantOutcome;
}

export interface AssistantPageApi {
  loadConversation(): Promise<AssistantConversation>;
  sendMessage(text: string): Promise<AssistantConversationResult>;
  confirmPendingAction(actionId: string, confirmed: boolean): Promise<AssistantConversationResult>;
}

export interface AssistantPageProps {
  api?: AssistantPageApi;
  onNavigate?: (href: string) => void;
}

const unavailableApi: AssistantPageApi = {
  loadConversation: async () => {
    throw new Error("AI 助手目前暂不可用。");
  },
  sendMessage: async () => {
    throw new Error("AI 助手目前暂不可用。");
  },
  confirmPendingAction: async () => {
    throw new Error("AI 助手目前暂不可用。");
  }
};

function messageFor(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "LLM_NOT_CONFIGURED") {
    return "尚未配置 LLM，请前往系统配置页面完成设置。";
  }
  if (typeof error === "object" && error !== null && "userMessage" in error && typeof error.userMessage === "string") {
    return error.userMessage;
  }

  return "暂时无法完成请求，请稍后重试。";
}

export function AssistantPage({ api = unavailableApi, onNavigate }: AssistantPageProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [pendingAction, setPendingAction] = useState<AssistantPendingAction | undefined>();
  const [outcome, setOutcome] = useState<AssistantOutcome | undefined>();
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();

  function applyConversation(conversation: AssistantConversationResult) {
    if (conversation.messages) {
      setMessages(conversation.messages);
    }
    setPendingAction(conversation.pendingAction);
    setOutcome(conversation.outcome);
    if (conversation.outcome?.kind === "completed" && conversation.outcome.resource) {
      onNavigate?.(conversation.outcome.resource.href);
    }
  }

  useEffect(() => {
    let active = true;
    void api.loadConversation().then(
      (conversation) => {
        if (active) {
          applyConversation(conversation);
          setLoading(false);
        }
      },
      (reason: unknown) => {
        if (active) {
          setError(messageFor(reason));
          setLoading(false);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [api]);

  async function submitMessage(text: string) {
    if (submitting || !text.trim()) {
      return;
    }

    setSubmitting(true);
    setError(undefined);
    try {
      const nextConversation = await api.sendMessage(text);
      applyConversation(nextConversation);
      setInput("");
    } catch (reason) {
      setError(messageFor(reason));
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(actionId: string, confirmed: boolean) {
    if (submitting) {
      return;
    }

    setSubmitting(true);
    setError(undefined);
    try {
      applyConversation(await api.confirmPendingAction(actionId, confirmed));
    } catch (reason) {
      setError(messageFor(reason));
    } finally {
      setSubmitting(false);
    }
  }

  function runAction(action: AssistantAction) {
    if (action.kind === "navigate" && action.href) {
      onNavigate?.(action.href);
      return;
    }
    if (action.kind === "send_message" && action.value) {
      void submitMessage(action.value);
    }
  }

  return (
    <section aria-label="AI 助手">
      <h1>AI 助手</h1>
      {loading ? <p>正在恢复会话…</p> : null}
      {error ? <p role="alert">{error}{error.includes("配置 LLM") ? <> <a href="/configuration">前往系统配置</a></> : null}</p> : null}
      <ol aria-label="会话消息">
        {messages.map((message) => <li key={message.id}>{message.content}</li>)}
      </ol>
      {outcome ? (
        <section aria-label="处理结果">
          <p>{outcome.message}</p>
          {outcome.actions?.map((action) => (
            <button key={action.id} type="button" disabled={submitting} onClick={() => runAction(action)}>
              {action.label}
            </button>
          ))}
        </section>
      ) : null}
      {pendingAction?.kind === "confirmation" ? (
        <ConfirmationCard action={pendingAction} disabled={submitting} onDecision={(confirmed) => void decide(pendingAction.id, confirmed)} />
      ) : null}
      {pendingAction?.kind === "ambiguous_target" ? (
        <section aria-label="请选择目标">
          <h2>{pendingAction.title}</h2>
          {pendingAction.choices.map((choice) => (
            <button key={choice.id} type="button" disabled={submitting} onClick={() => void submitMessage(choice.value)}>
              {choice.label}
            </button>
          ))}
        </section>
      ) : null}
      <form onSubmit={(event) => { event.preventDefault(); void submitMessage(input); }}>
        <label htmlFor="assistant-message">输入消息</label>
        <input id="assistant-message" value={input} disabled={submitting} onChange={(event) => setInput(event.target.value)} />
        <button type="submit" disabled={submitting || !input.trim()}>发送</button>
      </form>
    </section>
  );
}
