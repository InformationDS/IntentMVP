import type { Repositories as ContractRepositories, UnitOfWork as ContractUnitOfWork } from "@intent-mvp/contracts";
import type {
  AppSetting, AuditLog, Conversation, ConversationMessage, ExerciseLibraryEntry, IntentEvent,
  Lesson, LlmConfigMetadata, NewExerciseLibraryEntry, NewLesson, NewStudent, NewTrainingRecord,
  PendingAction, Student, TrainingExercise, TrainingRecord
} from "./model.js";

export interface StudentRepository {
  findById(id: string): Student | undefined;
  list(): Student[];
  create(input: NewStudent): Student;
  replace(student: Student, expectedVersion: number): Student | undefined;
}

export interface LessonRepository {
  findById(id: string): Lesson | undefined;
  findByIdempotencyKey(idempotencyKey: string): Lesson | undefined;
  listByStudent(studentId: string): Lesson[];
  listByRange(startAt: string, endAt: string): Lesson[];
  create(input: NewLesson): Lesson;
  replace(lesson: Lesson, expectedVersion: number): Lesson | undefined;
}

export interface TrainingRecordRepository {
  findById(id: string): TrainingRecord | undefined;
  findByIdempotencyKey(idempotencyKey: string): TrainingRecord | undefined;
  list(filter?: import("./model.js").TrainingRecordFilter): TrainingRecord[];
  listByStudent(studentId: string): TrainingRecord[];
  findDetailById(id: string): import("./model.js").TrainingRecordDetail | undefined;
  create(input: NewTrainingRecord): TrainingRecord;
  replace(record: TrainingRecord, expectedVersion: number): TrainingRecord | undefined;
}

export interface TrainingExerciseRepository {
  listByTrainingRecord(trainingRecordId: string): TrainingExercise[];
  create(exercise: TrainingExercise): TrainingExercise;
  replace(exercise: TrainingExercise, expectedVersion: number): TrainingExercise | undefined;
}

export interface ExerciseLibraryRepository {
  findById(id: string): ExerciseLibraryEntry | undefined;
  listActive(): ExerciseLibraryEntry[];
  create(entry: NewExerciseLibraryEntry): ExerciseLibraryEntry;
  replace(entry: ExerciseLibraryEntry, expectedVersion: number): ExerciseLibraryEntry | undefined;
}

export interface AppSettingsRepository {
  get(key: string): AppSetting | undefined;
  set(setting: AppSetting): AppSetting;
}

export interface LlmConfigMetadataRepository {
  get(): LlmConfigMetadata | undefined;
  set(metadata: LlmConfigMetadata): LlmConfigMetadata;
}

export interface ConversationRepository {
  findById(id: string): Conversation | undefined;
  create(conversation: Conversation): Conversation;
  replace(conversation: Conversation, expectedVersion: number): Conversation | undefined;
}

export interface ConversationMessageRepository {
  listByConversation(conversationId: string): ConversationMessage[];
  create(message: ConversationMessage): ConversationMessage;
}

export interface PendingActionRepository {
  findById(id: string): PendingAction | undefined;
  findByIdempotencyKey(idempotencyKey: string): PendingAction | undefined;
  listExpired(before: string): PendingAction[];
  create(action: PendingAction): PendingAction;
  replace(action: PendingAction, expectedVersion: number): PendingAction | undefined;
}

export interface IntentEventRepository {
  findById(id: string): IntentEvent | undefined;
  list(filter?: import("./model.js").IntentEventFilter): IntentEvent[];
  create(event: IntentEvent): IntentEvent;
}

export interface AuditLogRepository {
  findById(id: string): AuditLog | undefined;
  list(filter?: import("./model.js").AuditLogFilter): AuditLog[];
  create(log: AuditLog): AuditLog;
}

export interface Repositories extends ContractRepositories {
  students: StudentRepository;
  lessons: LessonRepository;
  trainingRecords: TrainingRecordRepository;
  trainingExercises: TrainingExerciseRepository;
  exerciseLibrary: ExerciseLibraryRepository;
  appSettings: AppSettingsRepository;
  llmConfigMetadata: LlmConfigMetadataRepository;
  conversations: ConversationRepository;
  conversationMessages: ConversationMessageRepository;
  pendingActions: PendingActionRepository;
  intentEvents: IntentEventRepository;
  auditLogs: AuditLogRepository;
}

export interface UnitOfWork extends ContractUnitOfWork {
  transaction<T>(work: (repositories: Repositories) => T): T;
}
