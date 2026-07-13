import { useEffect, useState } from "react";
import Type from "typebox";
import { apiClient } from "../../api/client.js";

export interface StudentListItem { id: string; name: string; nextLessonAt?: string; }
export interface StudentDetail extends StudentListItem {
  recentLessons: string[];
  recentTraining: string[];
}
export interface StudentsPageApi {
  listStudents(query: string): Promise<StudentListItem[]>;
  getStudent(id: string): Promise<StudentDetail>;
}

const StudentListSchema = Type.Array(Type.Object({ id: Type.String(), name: Type.String(), nextLessonAt: Type.Optional(Type.String()) }));
const StudentDetailSchema = Type.Object({
  id: Type.String(), name: Type.String(), nextLessonAt: Type.Optional(Type.String()),
  recentLessons: Type.Array(Type.String()), recentTraining: Type.Array(Type.String())
});
const defaultApi: StudentsPageApi = {
  listStudents: (query) => apiClient.get(`/students?${new URLSearchParams({ q: query })}`, StudentListSchema),
  getStudent: (id) => apiClient.get(`/students/${encodeURIComponent(id)}`, StudentDetailSchema)
};

function assistantUrl(id: string): string {
  return `/assistant?context=${encodeURIComponent(JSON.stringify({ type: "student", id }))}`;
}

export function StudentsPage({ api = defaultApi }: { api?: StudentsPageApi }) {
  const [query, setQuery] = useState("");
  const [students, setStudents] = useState<StudentListItem[] | undefined>();
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState<StudentDetail | undefined>();
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    let current = true;
    setStudents(undefined); setError(false); setDetail(undefined); setDetailError(false);
    void api.listStudents(query).then(
      (items) => { if (current) setStudents(items); },
      () => { if (current) setError(true); }
    );
    return () => { current = false; };
  }, [api, query]);

  const selectStudent = (id: string) => {
    setDetail(undefined); setDetailError(false);
    void api.getStudent(id).then(setDetail, () => setDetailError(true));
  };

  return <section aria-labelledby="students-title">
    <h1 id="students-title">学员管理</h1>
    <p>此页面只读；学员资料变更请在 AI 助手中操作。</p>
    <label>搜索学员 <input aria-label="搜索学员" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {students === undefined && !error ? <p>正在加载学员…</p> : null}
    {error ? <p role="alert">无法加载学员，请稍后重试。</p> : null}
    {students?.length === 0 ? <p>暂无学员</p> : null}
    {students?.length ? <ul aria-label="学员列表">{students.map((student) => <li key={student.id}>
      <strong>{student.name}</strong>{student.nextLessonAt ? <span>下次课程：{student.nextLessonAt}</span> : null}
      <button type="button" onClick={() => selectStudent(student.id)}>查看{student.name}详情</button>
    </li>)}</ul> : null}
    {detailError ? <p role="alert">无法加载学员详情，请稍后重试。</p> : null}
    {detail ? <article aria-label={`${detail.name}详情`}>
      <h2>{detail.name}</h2>
      <p>{detail.nextLessonAt ? `下次课程：${detail.nextLessonAt}` : "暂无下次课程"}</p>
      <h3>近期课程</h3><ul>{detail.recentLessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
      <h3>近期训练</h3><ul>{detail.recentTraining.map((training) => <li key={training}>{training}</li>)}</ul>
      <a href={assistantUrl(detail.id)}>在 AI 助手中操作：{detail.name}</a>
    </article> : null}
  </section>;
}
