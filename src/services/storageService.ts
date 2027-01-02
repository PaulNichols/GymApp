import { abdominalCrunchMachine, assistedDips, defaultPrograms } from '../data/defaultPrograms';
import type { ExportData, Program, WorkoutEntry } from '../types';
import { findLatestRecordedEntry } from './workoutHistory';

const APP_VERSION = '0.1.0';
const PROGRAMS_KEY = 'swimGymTracker.programs';
const HISTORY_KEY = 'swimGymTracker.history';
const PROGRAM_MIGRATION_KEY = 'swimGymTracker.programMigration';
const DEFAULT_EXERCISE_MIGRATION = '2027-01-program-a-leg-press';
const ASSISTED_DIPS_MIGRATION = '2027-01-assisted-dips';
const UPPER_BODY_MIGRATION = '2026-10-upper-body-flexibility';
const PREVIOUS_EXERCISE_MIGRATION = '2026-09-flexibility-additions';
const LEG_EXTENSION_MIGRATION = '2026-07-leg-extension';
const FLEXIBILITY_ADDITION_IDS = new Set(['bird-dog', 'glute-bridge']);
const UPPER_BODY_ADDITION_IDS = new Set(['seated-chest-opener', 'cross-body-shoulder-stretch', 'seated-upper-back-twist']);
const CATEGORIES = new Set(['pull', 'row', 'legs', 'core', 'shoulders', 'power', 'arms', 'mobility']);
const REPLACED_DEFAULT_EXERCISE_IDS = new Set([
  'step-up-bulgarian-split-squat',
  'landmine-press',
  'pallof-press',
  'hip-adductor-machine',
]);

const cloneDefaults = (): Program[] => structuredClone(defaultPrograms);
const defaultExercises = new Map(defaultPrograms.flatMap((program) => program.exercises.map((exercise) => [exercise.id, exercise])));
const defaultProgramsById = new Map(defaultPrograms.map((program) => [program.id, program]));

const enrichPrograms = (programs: Program[]): Program[] =>
  programs.map((program) => ({
    ...program,
    trainingNote: program.trainingNote || defaultProgramsById.get(program.id)?.trainingNote,
    exercises: program.exercises.map((exercise) => {
      const defaults = defaultExercises.get(exercise.id);

      return {
        ...exercise,
        guideCues: exercise.guideCues && exercise.guideCues.length > 0 ? exercise.guideCues : defaults?.guideCues,
        videoUrl: exercise.videoUrl || defaults?.videoUrl,
        swimDescription: exercise.swimDescription || defaults?.swimDescription,
      };
    }),
  }));

const appendMissingDefaultPrograms = (programs: Program[]): Program[] => {
  const existingProgramIds = new Set(programs.map((program) => program.id));
  const missingPrograms = defaultPrograms.filter((program) => !existingProgramIds.has(program.id));

  return missingPrograms.length > 0 ? [...programs, ...structuredClone(missingPrograms)] : programs;
};

const hasAssistedDips = (program: Program): boolean =>
  program.exercises.some((item) => item.id === assistedDips.id || /^assisted dips?$/i.test(item.name.trim()));

const appendMissingDefaultExercises = (programs: Program[], includedExerciseIds?: ReadonlySet<string>): Program[] =>
  programs.map((program) => {
    const defaultProgram = defaultProgramsById.get(program.id);

    if (!defaultProgram) {
      return program;
    }

    const existingExerciseIds = new Set(program.exercises.map((exercise) => exercise.id));
    if (program.id === 'program-b' && hasAssistedDips(program)) {
      existingExerciseIds.add(assistedDips.id);
    }
    const missingExercises = defaultProgram.exercises.filter(
      (exercise) =>
        !existingExerciseIds.has(exercise.id) && (!includedExerciseIds || includedExerciseIds.has(exercise.id)),
    );

    return missingExercises.length > 0
      ? {
          ...program,
          exercises: [...program.exercises, ...structuredClone(missingExercises)],
        }
      : program;
  });

const removeReplacedDefaultExercises = (programs: Program[]): Program[] =>
  programs.map((program) => ({
    ...program,
    exercises: program.exercises.filter((exercise) => !REPLACED_DEFAULT_EXERCISE_IDS.has(exercise.id)),
  }));

const addAssistedDips = (program: Program): Program => {
  if (program.id !== 'program-b' || hasAssistedDips(program)) {
    return program;
  }

  const exercises = [...program.exercises];
  const pressdown = exercises.findIndex((item) => item.id === 'triceps-pressdown');
  exercises.splice(pressdown < 0 ? exercises.length : pressdown, 0, structuredClone(assistedDips));
  return { ...program, exercises };
};

const replaceRotaryTorsoMachine = (program: Program): Program => {
  if (program.id !== 'program-a') {
    return program;
  }

  const hasAbdominalCrunch = program.exercises.some((exercise) => exercise.id === abdominalCrunchMachine.id);
  return {
    ...program,
    exercises: program.exercises.flatMap((exercise) => {
      if (exercise.id !== 'rotary-torso-machine') {
        return [exercise];
      }

      return hasAbdominalCrunch ? [] : [structuredClone(abdominalCrunchMachine)];
    }),
  };
};

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = <T,>(key: string, value: T): void => {
  localStorage.setItem(key, JSON.stringify(value));
};

const sortHistory = (history: WorkoutEntry[]): WorkoutEntry[] =>
  [...history].sort((a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime());

const hasValidProgramShape = (programs: unknown): programs is Program[] =>
  Array.isArray(programs) &&
  programs.every(
    (program) =>
      typeof program === 'object' &&
      program !== null &&
      'id' in program &&
      typeof program.id === 'string' &&
      'name' in program &&
      typeof program.name === 'string' &&
      'description' in program &&
      typeof program.description === 'string' &&
      (program.trainingNote === undefined || typeof program.trainingNote === 'string') &&
      'exercises' in program &&
      Array.isArray((program as Program).exercises) &&
      (program as Program).exercises.every(
        (exercise) =>
          typeof exercise.id === 'string' &&
          typeof exercise.name === 'string' &&
          typeof exercise.equipment === 'string' &&
          typeof exercise.unit === 'string' &&
          typeof exercise.category === 'string' &&
          CATEGORIES.has(exercise.category) &&
          (exercise.imageUrl === undefined || typeof exercise.imageUrl === 'string') &&
          (exercise.videoUrl === undefined || typeof exercise.videoUrl === 'string') &&
          (exercise.swimDescription === undefined || typeof exercise.swimDescription === 'string') &&
          (exercise.guideCues === undefined ||
            (Array.isArray(exercise.guideCues) && exercise.guideCues.every((cue) => typeof cue === 'string'))),
      ),
  );

const hasValidHistoryShape = (history: unknown): history is WorkoutEntry[] =>
  Array.isArray(history) &&
  history.every(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      'id' in entry &&
      typeof entry.id === 'string' &&
      'exerciseId' in entry &&
      typeof entry.exerciseId === 'string' &&
      'exerciseName' in entry &&
      typeof entry.exerciseName === 'string' &&
      'programName' in entry &&
      typeof entry.programName === 'string' &&
      'completedAt' in entry &&
      typeof entry.completedAt === 'string' &&
      'value' in entry &&
      typeof entry.value === 'string' &&
      'unit' in entry &&
      typeof entry.unit === 'string',
  );

export const storageService = {
  getPrograms(): Program[] {
    const programs = readJson<Program[] | null>(PROGRAMS_KEY, null);
    if (!hasValidProgramShape(programs)) {
      const defaults = cloneDefaults();
      writeJson(PROGRAMS_KEY, defaults);
      localStorage.setItem(PROGRAM_MIGRATION_KEY, DEFAULT_EXERCISE_MIGRATION);
      return defaults;
    }

    const enriched = appendMissingDefaultPrograms(enrichPrograms(programs.map(replaceRotaryTorsoMachine)));
    const currentMigration = localStorage.getItem(PROGRAM_MIGRATION_KEY);
    const hasDipUpdate = currentMigration === ASSISTED_DIPS_MIGRATION || currentMigration === DEFAULT_EXERCISE_MIGRATION;
    let migrated = hasDipUpdate ? enriched : enriched.map(addAssistedDips);

    if (currentMigration === PREVIOUS_EXERCISE_MIGRATION) {
      migrated = appendMissingDefaultExercises(migrated, UPPER_BODY_ADDITION_IDS);
    } else if (currentMigration === LEG_EXTENSION_MIGRATION) {
      migrated = appendMissingDefaultExercises(migrated, new Set([...FLEXIBILITY_ADDITION_IDS, ...UPPER_BODY_ADDITION_IDS]));
    } else if (currentMigration !== UPPER_BODY_MIGRATION && !hasDipUpdate) {
      migrated = appendMissingDefaultExercises(removeReplacedDefaultExercises(migrated));
    }

    if (currentMigration !== DEFAULT_EXERCISE_MIGRATION) {
      migrated = migrated.map((program) =>
        program.id === 'program-a'
          ? { ...program, exercises: program.exercises.filter((exercise) => exercise.id !== 'single-leg-leg-press') }
          : program,
      );
    }

    writeJson(PROGRAMS_KEY, migrated);
    localStorage.setItem(PROGRAM_MIGRATION_KEY, DEFAULT_EXERCISE_MIGRATION);
    return migrated;
  },

  savePrograms(programs: Program[]): void {
    writeJson(PROGRAMS_KEY, programs);
  },

  resetToDefaults(): Program[] {
    const defaults = cloneDefaults();
    writeJson(PROGRAMS_KEY, defaults);
    localStorage.setItem(PROGRAM_MIGRATION_KEY, DEFAULT_EXERCISE_MIGRATION);
    return defaults;
  },

  getWorkoutHistory(): WorkoutEntry[] {
    const history = readJson<WorkoutEntry[] | null>(HISTORY_KEY, null);
    return hasValidHistoryShape(history) ? history : [];
  },

  saveWorkoutHistory(history: WorkoutEntry[]): void {
    writeJson(HISTORY_KEY, history);
  },

  saveWorkoutEntry(entry: WorkoutEntry): void {
    const existing = this.getWorkoutHistory();
    writeJson(HISTORY_KEY, [...existing, entry]);
  },

  upsertWorkoutEntry(entry: WorkoutEntry): void {
    const existing = this.getWorkoutHistory();
    const index = existing.findIndex((current) => current.id === entry.id);

    if (index === -1) {
      writeJson(HISTORY_KEY, [...existing, entry]);
      return;
    }

    const next = [...existing];
    next[index] = entry;
    writeJson(HISTORY_KEY, next);
  },

  saveWorkoutEntries(entries: WorkoutEntry[]): void {
    if (entries.length === 0) {
      return;
    }

    const existing = this.getWorkoutHistory();
    writeJson(HISTORY_KEY, [...existing, ...entries]);
  },

  getLatestEntryForExercise(exerciseId: string, excludedEntryIds?: ReadonlySet<string>): WorkoutEntry | undefined {
    return findLatestRecordedEntry(this.getWorkoutHistory(), exerciseId, excludedEntryIds);
  },

  exportData(): ExportData {
    return {
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      programs: this.getPrograms(),
      workoutHistory: this.getWorkoutHistory(),
    };
  },

  importData(data: unknown): boolean {
    if (
      typeof data !== 'object' ||
      data === null ||
      !('programs' in data) ||
      !('workoutHistory' in data) ||
      !hasValidProgramShape((data as ExportData).programs) ||
      !hasValidHistoryShape((data as ExportData).workoutHistory)
    ) {
      return false;
    }

    writeJson(PROGRAMS_KEY, (data as ExportData).programs);
    writeJson(HISTORY_KEY, (data as ExportData).workoutHistory);
    return true;
  },

  restoreFromExportData(data: unknown): { historyAdded: number; historyTotal: number; programsChanged: boolean } | null {
    if (
      typeof data !== 'object' ||
      data === null ||
      !('programs' in data) ||
      !('workoutHistory' in data) ||
      !hasValidProgramShape((data as ExportData).programs) ||
      !hasValidHistoryShape((data as ExportData).workoutHistory)
    ) {
      return null;
    }

    const imported = data as ExportData;
    const existingProgramRaw = localStorage.getItem(PROGRAMS_KEY);
    let programsChanged = false;

    if (!existingProgramRaw) {
      writeJson(PROGRAMS_KEY, appendMissingDefaultPrograms(enrichPrograms(imported.programs)));
      programsChanged = true;
    } else {
      const existingPrograms = this.getPrograms();
      const existingProgramIds = new Set(existingPrograms.map((program) => program.id));
      const missingPrograms = imported.programs.filter((program) => !existingProgramIds.has(program.id));

      if (missingPrograms.length > 0) {
        writeJson(PROGRAMS_KEY, appendMissingDefaultPrograms(enrichPrograms([...existingPrograms, ...missingPrograms])));
        programsChanged = true;
      }
    }

    const existingHistory = this.getWorkoutHistory();
    const existingEntryIds = new Set(existingHistory.map((entry) => entry.id));
    const missingHistory = imported.workoutHistory.filter((entry) => !existingEntryIds.has(entry.id));

    if (missingHistory.length > 0) {
      writeJson(HISTORY_KEY, sortHistory([...existingHistory, ...missingHistory]));
    }

    return {
      historyAdded: missingHistory.length,
      historyTotal: existingHistory.length + missingHistory.length,
      programsChanged,
    };
  },
};
