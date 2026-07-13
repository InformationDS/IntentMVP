import { useEffect, useState } from "react";
import Type from "typebox";
import { apiClient } from "../../api/client.js";

export interface TrainingRecordFilters { student: string; date: string; bodyPart: "all" | "legs" | "upper" | "core"; }
export interface TrainingRecordListItem { id: string; studentName: string; trainingDate: string; bodyPart: string; summary: string; }
export interface TrainingRecordDetail extends TrainingRecordListItem { exercises: Array<{ name: string; weight: string; sets: number; reps: number }>; }
export interface TrainingRecordsPageApi {
  listTrainingRecords(filters: TrainingRecordFilters): Promise<TrainingRecordListItem[]>;
  getTrainingRecord(id: string): Promise<TrainingRecordDetail>;
}

const TrainingRecordListSchema = Type.Array(Type.Object({ id: Type.String(), studentName: Type.String(), trainingDate: Type.String(), bodyPart: Type.String(), summary: Type.String() }));
const TrainingRecordDetailSchema = Type.Object({
  id: Type.String(), studentName: Type.String(), trainingDate: Type.String(), bodyPart: Type.String(), summary: Type.String(),
  exercises: Type.Array(Type.Object({ name: Type.String(), weight: Type.String(), sets: Type.Number(), reps: Type.Number() }))
});
const defaultApi: TrainingRecordsPageApi = {
  listTrainingRecords: (filters) => apiClient.get(`/training-records?${new URLSearchParams({ student: filters.student, date: filters.date, bodyPart: filters.bodyPart })}`, TrainingRecordListSchema),
  getTrainingRecord: (id) => apiClient.get(`/training-records/${encodeURIComponent(id)}`, TrainingRecordDetailSchema)
};

function assistantUrl(id: string): string {
  return `/assistant?context=${encodeURIComponent(JSON.stringify({ type: "training_record", id }))}`;
}

export function TrainingRecordsPage({ api = defaultApi }: { api?: TrainingRecordsPageApi }) {
  const [filters, setFilters] = useState<TrainingRecordFilters>({ student: "", date: "", bodyPart: "all" });
  const [records, setRecords] = useState<TrainingRecordListItem[] | undefined>();
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState<TrainingRecordDetail | undefined>();
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    let current = true;
    setRecords(undefined); setError(false); setDetail(undefined); setDetailError(false);
    void api.listTrainingRecords(filters).then(
      (items) => { if (current) setRecords(items); },
      () => { if (current) setError(true); }
    );
    return () => { current = false; };
  }, [api, filters]);

  const showDetail = (id: string) => {
    setDetail(undefined); setDetailError(false);
    void api.getTrainingRecord(id).then(setDetail, () => setDetailError(true));
  };

  return <section aria-labelledby="training-title">
    <h1 id="training-title">训练记录</h1>
    <p>此页面只读；要修改记录时，请在 AI 助手中操作。</p>
    <label>学员 <input aria-label="学员" value={filters.student} onChange={(event) => setFilters((value) => ({ ...value, student: event.target.value }))} /></label>
    <label>日期 <input aria-label="日期" type="date" value={filters.date} onChange={(event) => setFilters((value) => ({ ...value, date: event.target.value }))} /></label>
    <label>训练部位 <select aria-label="训练部位" value={filters.bodyPart} onChange={(event) => setFilters((value) => ({ ...value, bodyPart: event.target.value as TrainingRecordFilters["bodyPart"] }))}>
      <option value="all">全部</option><option value="legs">腿部</option><option value="upper">上肢</option><option value="core">核心</option>
    </select></label>
    {records === undefined && !error ? <p>正在加载训练记录…</p> : null}
    {error ? <p role="alert">无法加载训练记录，请稍后重试。</p> : null}
    {records?.length === 0 ? <p>暂无训练记录</p> : null}
    {records?.length ? <ul aria-label="训练记录列表">{records.map((record) => <li key={record.id}>
      <strong>{record.studentName}</strong> <span>{record.trainingDate}</span> <span>{record.bodyPart}</span> <span>{record.summary}</span>
      <button type="button" onClick={() => showDetail(record.id)}>查看训练记录 {record.trainingDate}</button>
    </li>)}</ul> : null}
    {detailError ? <p role="alert">无法加载训练记录详情，请稍后重试。</p> : null}
    {detail ? <article aria-label={`${detail.trainingDate}训练详情`}>
      <h2>{detail.studentName} · {detail.trainingDate}</h2><p>{detail.bodyPart}</p>
      <ul>{detail.exercises.map((exercise) => <li key={exercise.name}>{exercise.name}：{exercise.weight} · {exercise.sets} 组 · {exercise.reps} 次</li>)}</ul>
      <p>{detail.summary}</p><a href={assistantUrl(detail.id)}>在 AI 助手中操作：训练记录 {detail.trainingDate}</a>
    </article> : null}
  </section>;
}
