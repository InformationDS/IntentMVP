export interface RepositoryResult<T> {
  ok: boolean;
  value?: T;
  error?: { code: string; message: string; retryable: boolean };
}

export interface Repositories {
  readonly [name: string]: unknown;
}

export interface UnitOfWork {
  transaction<T>(work: (repositories: Repositories) => T): T;
}

export interface LessonResource {
  id: string;
  studentId: string;
  startAt: string;
  endAt: string;
  status: "scheduled" | "cancelled";
  version: number;
}

export interface TrainingRecordResource {
  id: string;
  studentId: string;
  trainingDate: string;
  version: number;
}
