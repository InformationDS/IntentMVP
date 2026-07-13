import { useEffect, useState } from "react";
import Type from "typebox";
import { apiClient } from "../../api/client.js";

export type LessonView = "day" | "week" | "list";

export interface LessonListFilters {
  view: LessonView;
  date: string;
  student: string;
  status: "all" | "scheduled" | "cancelled";
}

export interface LessonListItem {
  id: string;
  studentName: string;
  startAt: string;
  endAt: string;
  displayTime: string;
  status: "scheduled" | "cancelled";
  updatedAt: string;
  rescheduledFrom?: string;
}

export interface LessonDetail extends LessonListItem {
  notes?: string;
}

export interface LessonsPageApi {
  listLessons(filters: LessonListFilters): Promise<LessonListItem[]>;
  getLesson(id: string): Promise<LessonDetail>;
}

const LessonListSchema = Type.Array(Type.Object({
  id: Type.String(), studentName: Type.String(), startAt: Type.String(), endAt: Type.String(),
  displayTime: Type.String(), status: Type.Union([Type.Literal("scheduled"), Type.Literal("cancelled")]),
  updatedAt: Type.String(), rescheduledFrom: Type.Optional(Type.String())
}));
const LessonDetailSchema = Type.Object({
  id: Type.String(), studentName: Type.String(), startAt: Type.String(), endAt: Type.String(),
  displayTime: Type.String(), status: Type.Union([Type.Literal("scheduled"), Type.Literal("cancelled")]),
  updatedAt: Type.String(), rescheduledFrom: Type.Optional(Type.String()), notes: Type.Optional(Type.String())
});

function toQuery(filters: LessonListFilters): string {
  const query = new URLSearchParams({
    view: filters.view, date: filters.date, student: filters.student, status: filters.status
  });
  return query.toString();
}

const defaultApi: LessonsPageApi = {
  listLessons: (filters) => apiClient.get(`/lessons?${toQuery(filters)}`, LessonListSchema),
  getLesson: (id) => apiClient.get(`/lessons/${encodeURIComponent(id)}`, LessonDetailSchema)
};

function assistantUrl(type: "lesson", id: string): string {
  return `/assistant?context=${encodeURIComponent(JSON.stringify({ type, id }))}`;
}

export function LessonsPage({ api = defaultApi }: { api?: LessonsPageApi }) {
  const [filters, setFilters] = useState<LessonListFilters>({ view: "day", date: "", student: "", status: "all" });
  const [lessons, setLessons] = useState<LessonListItem[] | undefined>();
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState<LessonDetail | undefined>();
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    let current = true;
    setLessons(undefined);
    setError(false); setDetail(undefined); setDetailError(false);
    void api.listLessons(filters).then(
      (items) => { if (current) setLessons(items); },
      () => { if (current) setError(true); }
    );
    return () => { current = false; };
  }, [api, filters]);

  const update = <K extends keyof LessonListFilters>(key: K, value: LessonListFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };
  const showDetail = (id: string) => {
    setDetail(undefined); setDetailError(false);
    void api.getLesson(id).then(setDetail, () => setDetailError(true));
  };

  return <section aria-labelledby="lessons-title">
    <h1 id="lessons-title">课程管理</h1>
    <p>此页面只读；需要调整课程时，请在 AI 助手中操作。</p>
    <label>视图 <select aria-label="视图" value={filters.view} onChange={(event) => update("view", event.target.value as LessonView)}>
      <option value="day">日视图</option><option value="week">周视图</option><option value="list">列表视图</option>
    </select></label>
    <label>日期 <input aria-label="日期" type="date" value={filters.date} onChange={(event) => update("date", event.target.value)} /></label>
    <label>学员 <input aria-label="学员" value={filters.student} onChange={(event) => update("student", event.target.value)} /></label>
    <label>状态 <select aria-label="状态" value={filters.status} onChange={(event) => update("status", event.target.value as LessonListFilters["status"])}>
      <option value="all">全部</option><option value="scheduled">已排课</option><option value="cancelled">已取消</option>
    </select></label>
    {lessons === undefined && !error ? <p>正在加载课程…</p> : null}
    {error ? <p role="alert">无法加载课程，请稍后重试。</p> : null}
    {lessons?.length === 0 ? <p>暂无课程</p> : null}
    {lessons?.length ? <ul aria-label="课程列表">{lessons.map((lesson) => <li key={lesson.id}>
      <strong>{lesson.studentName}</strong> <span>{lesson.displayTime}</span> <span>{lesson.status === "cancelled" ? "已取消" : "已排课"}</span>
      {lesson.rescheduledFrom ? <span>改期自 {lesson.rescheduledFrom}</span> : null}
      <span>更新于 {lesson.updatedAt}</span>
      <button type="button" onClick={() => showDetail(lesson.id)}>查看{lesson.studentName}课程详情</button>
      <a href={assistantUrl("lesson", lesson.id)}>在 AI 助手中操作：{lesson.studentName}</a>
    </li>)}</ul> : null}
    {detailError ? <p role="alert">无法加载课程详情，请稍后重试。</p> : null}
    {detail ? <article aria-label={`${detail.studentName}课程详情`}>
      <h2>{detail.studentName} · {detail.displayTime}</h2>
      <p>{detail.status === "cancelled" ? "已取消" : "已排课"}</p>
      <p>开始：{detail.startAt}</p><p>结束：{detail.endAt}</p>
      <p>更新于 {detail.updatedAt}</p>{detail.notes ? <p>{detail.notes}</p> : null}
      <a href={assistantUrl("lesson", detail.id)}>在 AI 助手中操作：{detail.studentName}</a>
    </article> : null}
  </section>;
}
