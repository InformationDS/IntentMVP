import { useEffect, useState } from "react";

export type ActivityOutcome = "completed" | "awaiting_confirmation" | "rejected" | "failed";

export interface ActivityItem {
  id: string;
  description: string;
  intent: string | null;
  outcome: ActivityOutcome;
  createdAt: string;
}

export interface ActivityAuditDetail {
  id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface ActivityPageApi {
  listActivity(filter?: { outcome?: ActivityOutcome }): Promise<ActivityItem[]>;
  getAuditDetail(id: string): Promise<ActivityAuditDetail>;
}

export interface ActivityPageProps {
  api: ActivityPageApi;
}

const outcomeLabels: Record<ActivityOutcome, string> = {
  completed: "成功",
  awaiting_confirmation: "等待确认",
  rejected: "已拒绝",
  failed: "失败"
};

export function ActivityPage({ api }: ActivityPageProps) {
  const [outcome, setOutcome] = useState<ActivityOutcome | "">("");
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState<ActivityAuditDetail | undefined>();
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(false);
    setDetail(undefined);
    const filter = outcome ? { outcome } : undefined;
    void api.listActivity(filter).then(
      (nextItems) => {
        if (!current) return;
        setItems(nextItems);
        setLoading(false);
      },
      () => {
        if (!current) return;
        setItems([]);
        setError(true);
        setLoading(false);
      }
    );
    return () => { current = false; };
  }, [api, outcome]);

  async function expandAudit(id: string) {
    setDetailError(false);
    try {
      setDetail(await api.getAuditDetail(id));
    } catch {
      setDetailError(true);
    }
  }

  return (
    <section aria-labelledby="activity-title">
      <h1 id="activity-title">操作记录</h1>
      <label>
        结果筛选
        <select value={outcome} onChange={(event) => setOutcome(event.target.value as ActivityOutcome | "")}>
          <option value="">全部</option>
          {Object.entries(outcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {loading ? <p>正在加载操作记录…</p> : null}
      {error ? <p role="alert">无法加载操作记录，请稍后重试。</p> : null}
      {!loading && !error && items.length === 0 ? <p>没有符合条件的操作记录。</p> : null}
      {!loading && !error && items.length > 0 ? (
        <ul aria-label="操作记录列表">
          {items.map((item) => (
            <li key={item.id}>
              <p>{item.description}</p>
              <p>{item.intent ?? "未识别意图"} · {outcomeLabels[item.outcome]} · {item.createdAt}</p>
              <button type="button" onClick={() => void expandAudit(item.id)}>查看变更</button>
            </li>
          ))}
        </ul>
      ) : null}
      {detailError ? <p role="alert">无法加载变更详情，请稍后重试。</p> : null}
      {detail ? (
        <section aria-label="变更详情">
          <h2>业务变更前后差异</h2>
          <pre>{JSON.stringify({ before: detail.before, after: detail.after }, null, 2)}</pre>
        </section>
      ) : null}
    </section>
  );
}
