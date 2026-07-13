import { useEffect, useState } from "react";

export interface ConfiguredLlm {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
  keyLast4: string | null;
}

export interface ConfiguredExercise {
  id: string;
  name: string;
  aliases: string[];
  bodyParts: string[];
  active: boolean;
  version: number;
}

export interface ConfigurationView {
  defaultLessonDurationMinutes: number;
  llm: ConfiguredLlm;
  exercises: ConfiguredExercise[];
}

export interface ConfigurationUpdate {
  defaultLessonDurationMinutes?: number;
  llm?: { baseUrl?: string; model?: string; apiKey?: string };
}

export interface ExerciseDraft {
  name: string;
  aliases: string[];
  bodyParts: string[];
}

export interface ConnectionResult {
  ok: boolean;
  latencyMs: number;
  errorCode?: string;
}

export interface ConfigurationPageApi {
  getConfiguration(): Promise<ConfigurationView>;
  updateConfiguration(input: ConfigurationUpdate): Promise<ConfigurationView>;
  addExercise(input: ExerciseDraft): Promise<ConfiguredExercise>;
  updateExercise(input: ConfiguredExercise): Promise<ConfiguredExercise>;
  deactivateExercise(id: string, expectedVersion: number): Promise<void>;
  clearLlmKey(): Promise<void>;
  testLlmConnection(): Promise<ConnectionResult>;
}

export interface ConfigurationPageProps {
  api: ConfigurationPageApi;
}

interface ExerciseForm {
  id?: string;
  version?: number;
  name: string;
  aliases: string;
  bodyParts: string;
}

const emptyExerciseForm: ExerciseForm = { name: "", aliases: "", bodyParts: "" };

function validDuration(value: number): boolean {
  return Number.isInteger(value) && value >= 15 && value <= 240 && value % 15 === 0;
}

function splitList(value: string): string[] {
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}

export function ConfigurationPage({ api }: ConfigurationPageProps) {
  const [configuration, setConfiguration] = useState<ConfigurationView | undefined>();
  const [duration, setDuration] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [actionSearch, setActionSearch] = useState("");
  const [exerciseForm, setExerciseForm] = useState<ExerciseForm>(emptyExerciseForm);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connectionMessage, setConnectionMessage] = useState("");

  useEffect(() => {
    let current = true;
    void api.getConfiguration().then(
      (next) => {
        if (!current) return;
        applyConfiguration(next);
        setLoading(false);
      },
      () => {
        if (!current) return;
        setError("无法加载配置，请稍后重试。");
        setLoading(false);
      }
    );
    return () => { current = false; };
  }, [api]);

  function applyConfiguration(next: ConfigurationView) {
    setConfiguration(next);
    setDuration(String(next.defaultLessonDurationMinutes));
    setBaseUrl(next.llm.baseUrl ?? "");
    setModel(next.llm.model ?? "");
    setApiKey("");
  }

  async function saveDuration() {
    const parsed = Number(duration);
    if (!validDuration(parsed)) {
      setError("课程时长必须是 15 至 240 分钟之间的 15 分钟倍数。");
      return;
    }
    try {
      setError("");
      applyConfiguration(await api.updateConfiguration({ defaultLessonDurationMinutes: parsed }));
    } catch {
      setError("无法保存课程设置，请稍后重试。");
    }
  }

  async function saveLlm() {
    const llm: NonNullable<ConfigurationUpdate["llm"]> = { baseUrl, model };
    if (apiKey.trim()) llm.apiKey = apiKey;
    try {
      setError("");
      applyConfiguration(await api.updateConfiguration({ llm }));
    } catch {
      setError("无法保存 LLM 设置，请稍后重试。");
    }
  }

  async function saveExercise() {
    const draft: ExerciseDraft = {
      name: exerciseForm.name.trim(), aliases: splitList(exerciseForm.aliases), bodyParts: splitList(exerciseForm.bodyParts)
    };
    if (!draft.name || draft.bodyParts.length === 0) {
      setError("请填写动作名称和训练部位。");
      return;
    }
    try {
      setError("");
      if (exerciseForm.id) {
        const updated = await api.updateExercise({ id: exerciseForm.id, version: exerciseForm.version ?? 1, active: true, ...draft });
        setConfiguration((current) => current ? { ...current, exercises: current.exercises.map((item) => item.id === updated.id ? updated : item) } : current);
      } else {
        const added = await api.addExercise(draft);
        setConfiguration((current) => current ? { ...current, exercises: [...current.exercises, added] } : current);
      }
      setExerciseForm(emptyExerciseForm);
    } catch {
      setError("无法保存动作，请稍后重试。");
    }
  }

  async function deactivate(exercise: ConfiguredExercise) {
    try {
      setError("");
      await api.deactivateExercise(exercise.id, exercise.version);
      setConfiguration((current) => current ? { ...current, exercises: current.exercises.map((item) => item.id === exercise.id ? { ...item, active: false } : item) } : current);
    } catch {
      setError("无法停用动作，请稍后重试。");
    }
  }

  async function clearKey() {
    try {
      setError("");
      await api.clearLlmKey();
      setConfiguration((current) => current ? { ...current, llm: { ...current.llm, configured: false, keyLast4: null } } : current);
      setApiKey("");
    } catch {
      setError("无法清除 API Key，请稍后重试。");
    }
  }

  async function testConnection() {
    try {
      const result = await api.testLlmConnection();
      setConnectionMessage(result.ok ? `连接成功（${result.latencyMs} ms）` : `连接失败（${result.errorCode ?? "未知错误"}）`);
    } catch {
      setConnectionMessage("连接测试失败，请稍后重试。");
    }
  }

  if (loading) return <p>正在加载配置…</p>;
  if (!configuration) return <p role="alert">{error || "无法加载配置，请稍后重试。"}</p>;

  const normalizedActionSearch = actionSearch.trim().toLocaleLowerCase();
  const visibleExercises = configuration.exercises.filter((exercise) => {
    if (!normalizedActionSearch) return true;
    return [exercise.name, ...exercise.aliases].some((value) => value.toLocaleLowerCase().includes(normalizedActionSearch));
  });

  return (
    <section aria-labelledby="configuration-title">
      <h1 id="configuration-title">系统配置</h1>
      {error ? <p role="alert">{error}</p> : null}
      <section aria-labelledby="lesson-settings-title">
        <h2 id="lesson-settings-title">课程设置</h2>
        <label>默认课程时长（分钟）<input value={duration} inputMode="numeric" onChange={(event) => setDuration(event.target.value)} /></label>
        <button type="button" onClick={() => void saveDuration()}>保存课程设置</button>
      </section>
      <section aria-labelledby="exercise-library-title">
        <h2 id="exercise-library-title">动作库</h2>
        <label>搜索动作<input value={actionSearch} onChange={(event) => setActionSearch(event.target.value)} /></label>
        {configuration.exercises.length === 0 ? <p>动作库为空。</p> : null}
        {configuration.exercises.length > 0 && visibleExercises.length === 0 ? <p>没有匹配的动作。</p> : null}
        {visibleExercises.length > 0 ? (
          <ul>{visibleExercises.map((exercise) => <li key={exercise.id}>{exercise.name}（{exercise.active ? "启用" : "已停用"}）
            <button type="button" onClick={() => setExerciseForm({ id: exercise.id, version: exercise.version, name: exercise.name, aliases: exercise.aliases.join(", "), bodyParts: exercise.bodyParts.join(", ") })}>编辑{exercise.name}</button>
            {exercise.active ? <button type="button" onClick={() => void deactivate(exercise)}>停用{exercise.name}</button> : null}
          </li>)}</ul>
        ) : null}
        <button type="button" onClick={() => setExerciseForm(emptyExerciseForm)}>添加动作</button>
        <label>动作名称<input value={exerciseForm.name} onChange={(event) => setExerciseForm((current) => ({ ...current, name: event.target.value }))} /></label>
        <label>别名（逗号分隔）<input value={exerciseForm.aliases} onChange={(event) => setExerciseForm((current) => ({ ...current, aliases: event.target.value }))} /></label>
        <label>训练部位<input value={exerciseForm.bodyParts} onChange={(event) => setExerciseForm((current) => ({ ...current, bodyParts: event.target.value }))} /></label>
        <button type="button" onClick={() => void saveExercise()}>保存动作</button>
      </section>
      <section aria-labelledby="llm-settings-title">
        <h2 id="llm-settings-title">LLM 设置</h2>
        <p>{configuration.llm.configured ? `已配置（Key 后四位：${configuration.llm.keyLast4 ?? "无"}）` : "未配置"}</p>
        <label>Base URL<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></label>
        <label>模型<input value={model} onChange={(event) => setModel(event.target.value)} /></label>
        <label>API Key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="new-password" /></label>
        <p>留空 API Key 将保留原值。</p>
        <button type="button" onClick={() => void saveLlm()}>保存 LLM 设置</button>
        <button type="button" onClick={() => void clearKey()}>清除 API Key</button>
        <button type="button" onClick={() => void testConnection()}>测试连接</button>
        {connectionMessage ? <p role="status">{connectionMessage}</p> : null}
      </section>
    </section>
  );
}
