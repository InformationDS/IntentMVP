import { randomUUID } from "node:crypto";
import type { Clock } from "@intent-mvp/contracts";
import type {
  AppSetting,
  AppSettingsRepository,
  ExerciseLibraryEntry,
  ExerciseLibraryRepository,
  NewExerciseLibraryEntry
} from "@intent-mvp/domain";

const defaultLessonDurationKey = "default_lesson_duration_minutes";
const defaultLessonDurationMinutes = 60;

export interface ActionInput {
  id?: string;
  name: string;
  aliases?: string[];
  bodyParts: NewExerciseLibraryEntry["bodyParts"];
}

export class SettingsService {
  private localDefaultLessonDuration: number | undefined;

  constructor(
    private readonly settingsRepository: AppSettingsRepository | undefined,
    private readonly exerciseLibraryRepository: ExerciseLibraryRepository | undefined,
    private readonly clock: Clock
  ) {}

  getDefaultLessonDuration(): number {
    const stored = this.settingsRepository?.get(defaultLessonDurationKey)?.value;
    return typeof stored === "number"
      ? stored
      : this.localDefaultLessonDuration ?? defaultLessonDurationMinutes;
  }

  updateDefaultLessonDuration(minutes: number): number {
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 240 || minutes % 15 !== 0) {
      throw new Error("VALIDATION_ERROR");
    }
    const existing = this.settingsRepository?.get(defaultLessonDurationKey);
    const setting: AppSetting = {
      key: defaultLessonDurationKey,
      value: minutes,
      version: (existing?.version ?? 0) + 1,
      updatedAt: this.clock.now().toISOString()
    };
    if (this.settingsRepository) this.settingsRepository.set(setting);
    else this.localDefaultLessonDuration = minutes;
    return minutes;
  }

  getActionLibrary(): ExerciseLibraryEntry[] {
    return this.exerciseLibraryRepository?.listActive() ?? [];
  }

  addAction(input: ActionInput): ExerciseLibraryEntry {
    const repository = this.requireExerciseLibraryRepository();
    const now = this.clock.now().toISOString();
    return repository.create({
      id: input.id ?? `exercise_${randomUUID()}`,
      name: input.name,
      aliases: input.aliases ?? [],
      bodyParts: input.bodyParts,
      active: true,
      createdAt: now,
      updatedAt: now
    });
  }

  updateAction(input: ExerciseLibraryEntry, expectedVersion: number): ExerciseLibraryEntry {
    const repository = this.requireExerciseLibraryRepository();
    const replaced = repository.replace({
      ...input,
      version: expectedVersion + 1,
      updatedAt: this.clock.now().toISOString()
    }, expectedVersion);
    if (!replaced) throw new Error("STALE_ACTION");
    return replaced;
  }

  deactivateAction(id: string, expectedVersion: number): ExerciseLibraryEntry {
    const repository = this.requireExerciseLibraryRepository();
    const existing = repository.findById(id);
    if (!existing) throw new Error("TARGET_NOT_FOUND");
    return this.updateAction({ ...existing, active: false }, expectedVersion);
  }

  private requireExerciseLibraryRepository(): ExerciseLibraryRepository {
    if (!this.exerciseLibraryRepository) throw new Error("CONFIGURATION_REPOSITORY_UNAVAILABLE");
    return this.exerciseLibraryRepository;
  }
}
