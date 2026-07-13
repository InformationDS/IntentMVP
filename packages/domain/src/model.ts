import type { ConversationState, IntentName } from "@intent-mvp/contracts";

export type BodyPart = "chest" | "back" | "shoulder" | "leg" | "core" | "biceps" | "triceps" | "glutes";
export type BodyPartsSource = "user_confirmed" | "exercise_library";
export type ExerciseMatchStatus = "matched" | "ambiguous" | "unmatched_with_candidates" | "unmatched" | "pending";

export interface VersionedEntity {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Student extends VersionedEntity {
  name: string;
  phone: string | null;
  notes: string | null;
  active: boolean;
}

export interface Lesson extends VersionedEntity {
  studentId: string;
  startAt: string;
  endAt: string;
  status: "scheduled" | "cancelled";
  notes: string | null;
  idempotencyKey: string | null;
}

export interface TrainingRecord extends VersionedEntity {
  studentId: string;
  trainingDate: string;
  bodyParts: BodyPart[];
  bodyPartsSource: BodyPartsSource | null;
  notes: string | null;
  idempotencyKey: string | null;
}

export interface TrainingRecordFilter {
  studentId?: string;
  startDate?: string;
  endDate?: string;
  bodyPart?: BodyPart;
}

export interface ExerciseCandidate {
  exerciseId: string;
  name: string;
  matchScore: number;
}

export interface TrainingExercise extends VersionedEntity {
  trainingRecordId: string;
  standardExerciseId: string | null;
  rawText: string;
  rawName: string | null;
  weight: number | null;
  weightUnit: string | null;
  sets: number | null;
  reps: number | null;
  repsText: string | null;
  note: string | null;
  matchStatus: ExerciseMatchStatus;
  exerciseCandidates: ExerciseCandidate[];
  position: number;
}

export interface TrainingRecordDetail extends TrainingRecord {
  exercises: TrainingExercise[];
}

export interface ExerciseLibraryEntry extends VersionedEntity {
  name: string;
  aliases: string[];
  bodyParts: BodyPart[];
  active: boolean;
}

export interface AppSetting {
  key: string;
  value: unknown;
  version: number;
  updatedAt: string;
}

export interface LlmConfigMetadata {
  baseUrl: string | null;
  model: string | null;
  configured: boolean;
  version: number;
  updatedAt: string;
}

export interface Conversation extends VersionedEntity {
  state: ConversationState;
  slots: Record<string, unknown>;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
}

export interface PendingAction extends VersionedEntity {
  conversationId: string;
  intent: IntentName;
  targetType: string | null;
  targetId: string | null;
  targetVersion: number | null;
  preview: Record<string, unknown>;
  expiresAt: string;
  status: "pending" | "confirmed" | "expired" | "cancelled";
  idempotencyKey: string | null;
}

export interface IntentEvent {
  id: string;
  conversationId: string | null;
  eventType: string;
  intent: IntentName | null;
  payload: Record<string, unknown>;
  idempotencyKey: string | null;
  createdAt: string;
}

export interface IntentEventFilter {
  conversationId?: string;
  eventType?: string;
  intent?: IntentName;
  from?: string;
  to?: string;
}

export interface AuditLog {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  idempotencyKey: string | null;
  createdAt: string;
}

export interface AuditLogFilter {
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
}

export type NewStudent = Omit<Student, "version" | "phone" | "notes" | "active"> & Partial<Pick<Student, "phone" | "notes" | "active">>;
export type NewLesson = Omit<Lesson, "version" | "notes" | "idempotencyKey"> & Partial<Pick<Lesson, "notes" | "idempotencyKey">>;
export type NewTrainingRecord = Omit<TrainingRecord, "version" | "bodyPartsSource" | "notes" | "idempotencyKey"> & Partial<Pick<TrainingRecord, "bodyPartsSource" | "notes" | "idempotencyKey">>;
export type NewExerciseLibraryEntry = Omit<ExerciseLibraryEntry, "version" | "aliases" | "active"> & Partial<Pick<ExerciseLibraryEntry, "aliases" | "active">>;
