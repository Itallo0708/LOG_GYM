import Dexie, { Table } from 'dexie';

export type WorkoutType = 'A' | 'B' | 'C';
export type WorkoutStatus = 'in_progress' | 'completed';

export interface WorkoutSet {
  id: string;
  exerciseId?: string;
  exerciseName?: string;
  exercise?: string;
  load: number;
  reps: number;
  date: string;
}

export interface WorkoutExercise {
  id: string;
  name: string;
  targetSets: number;
  targetReps: string;
  restSeconds: number;
}

export interface WorkoutTemplate {
  workoutType: WorkoutType;
  exercises: WorkoutExercise[];
}

export interface WorkoutSession {
  id: string;
  workoutType: WorkoutType;
  date: string;
  completedAt?: string;
  status: WorkoutStatus;
  sets: WorkoutSet[];
}

interface LegacySetLog {
  id?: number;
  session_id: string;
  workout_type?: string;
  exercise_name: string;
  load: number;
  reps: number;
  created_at?: string;
}

interface LegacyWorkoutDefinition {
  workout_type: string;
  exercise_names: string[];
}

interface LegacyWorkoutSession {
  id: string;
  workout_type: string;
  started_at: string;
  finished_at?: string;
}

function parseWorkoutType(value?: string): WorkoutType | undefined {
  const match = /^(?:treino\s*)?([abc])$/i.exec(value?.trim() ?? '');
  return match?.[1].toUpperCase() as WorkoutType | undefined;
}

export function createLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    bytes.forEach((_, index) => {
      bytes[index] = Math.floor(Math.random() * 256);
    });
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeExercise(value: unknown): WorkoutExercise {
  const exercise = isRecord(value) ? value : {};
  const name = typeof value === 'string'
    ? value
    : typeof exercise.name === 'string'
      ? exercise.name
      : typeof exercise.exerciseName === 'string'
        ? exercise.exerciseName
        : 'Exercício';
  return {
    id: typeof exercise.id === 'string' && exercise.id ? exercise.id : createLocalId(),
    name,
    targetSets: typeof exercise.targetSets === 'number' && Number.isFinite(exercise.targetSets)
      ? exercise.targetSets
      : 3,
    targetReps: typeof exercise.targetReps === 'string' ? exercise.targetReps : '8-12',
    restSeconds: typeof exercise.restSeconds === 'number' && Number.isFinite(exercise.restSeconds)
      ? exercise.restSeconds
      : 90,
  };
}

export function normalizeWorkoutTemplate(
  value: unknown,
  workoutType: WorkoutType
): { template: WorkoutTemplate; migrated: boolean } {
  const templateRecord = isRecord(value) ? value : {};
  const exerciseValues = Array.isArray(templateRecord.exercises)
    ? templateRecord.exercises
    : Array.isArray(templateRecord.exerciseNames)
      ? templateRecord.exerciseNames
      : [];
  const migrated = !Array.isArray(templateRecord.exercises) ||
    exerciseValues.some((exercise) =>
      !isRecord(exercise) ||
      typeof exercise.id !== 'string' ||
      typeof exercise.name !== 'string' ||
      typeof exercise.targetSets !== 'number' ||
      typeof exercise.targetReps !== 'string' ||
      typeof exercise.restSeconds !== 'number'
    );

  return {
    template: {
      workoutType,
      exercises: exerciseValues.map(normalizeExercise),
    },
    migrated,
  };
}

export class LogGymDB extends Dexie {
  setLogs!: Table<LegacySetLog, number>;
  workoutDefinitions!: Table<LegacyWorkoutDefinition, string>;
  workoutSessions!: Table<LegacyWorkoutSession, string>;
  templates!: Table<WorkoutTemplate, WorkoutType>;
  sessions!: Table<WorkoutSession, string>;

  constructor() {
    super('LogGymDB');
    this.version(1).stores({
      setLogs: '++id, session_id, exercise_name',
    });
    this.version(2).stores({
      setLogs: '++id, session_id, exercise_name, workout_type',
      workoutDefinitions: '&workout_type, updated_at',
      workoutSessions: '&id, workout_type, started_at, finished_at',
    });
    this.version(3)
      .stores({
        setLogs: '++id, session_id, exercise_name, workout_type',
        workoutDefinitions: '&workout_type, updated_at',
        workoutSessions: '&id, workout_type, started_at, finished_at',
        templates: '&workoutType',
        sessions: '&id, workoutType, status, date, [workoutType+status]',
      })
      .upgrade(async (transaction) => {
        const [legacyDefinitions, legacySessions, legacyLogs] = await Promise.all([
          transaction.table('workoutDefinitions').toArray() as Promise<LegacyWorkoutDefinition[]>,
          transaction.table('workoutSessions').toArray() as Promise<LegacyWorkoutSession[]>,
          transaction.table('setLogs').toArray() as Promise<LegacySetLog[]>,
        ]);
        const templates = transaction.table('templates');
        const sessions = transaction.table('sessions');

        for (const definition of legacyDefinitions) {
          const workoutType = parseWorkoutType(definition.workout_type);
          if (workoutType) {
            await templates.put({
              workoutType,
              exerciseNames: definition.exercise_names,
            });
          }
        }

        const migratedSessions = new Map<string, WorkoutSession>();
        for (const legacySession of legacySessions) {
          const workoutType = parseWorkoutType(legacySession.workout_type);
          if (!workoutType) continue;

          migratedSessions.set(legacySession.id, {
            id: legacySession.id,
            workoutType,
            date: legacySession.started_at || new Date().toISOString(),
            ...(legacySession.finished_at ? { completedAt: legacySession.finished_at } : {}),
            status: legacySession.finished_at ? 'completed' : 'in_progress',
            sets: [],
          });
        }

        const orphanSets = new Map<string, LegacySetLog[]>();
        for (const legacyLog of legacyLogs) {
          let session = migratedSessions.get(legacyLog.session_id);
          if (!session) {
            const workoutType = parseWorkoutType(legacyLog.workout_type);
            if (!workoutType) continue;

            const logs = orphanSets.get(legacyLog.session_id) ?? [];
            logs.push(legacyLog);
            orphanSets.set(legacyLog.session_id, logs);
            continue;
          }

          session.sets.push({
            id: `legacy-set-${legacyLog.id ?? session.sets.length}`,
            exerciseName: legacyLog.exercise_name,
            load: legacyLog.load,
            reps: legacyLog.reps,
            date: legacyLog.created_at ?? session.date,
          });
        }

        for (const [sessionId, logs] of orphanSets) {
          const workoutType = parseWorkoutType(logs[0]?.workout_type);
          if (!workoutType) continue;
          const date = logs.find((log) => log.created_at)?.created_at ?? new Date().toISOString();
          migratedSessions.set(sessionId, {
            id: sessionId,
            workoutType,
            date,
            completedAt: date,
            status: 'completed',
            sets: logs.map((log) => ({
              id: `legacy-set-${log.id ?? 0}`,
              exerciseName: log.exercise_name,
              load: log.load,
              reps: log.reps,
              date: log.created_at ?? date,
            })),
          });
        }

        await sessions.bulkPut([...migratedSessions.values()]);
      });
    this.version(4)
      .stores({
        setLogs: '++id, session_id, exercise_name, workout_type',
        workoutDefinitions: '&workout_type, updated_at',
        workoutSessions: '&id, workout_type, started_at, finished_at',
        templates: '&workoutType',
        sessions: '&id, workoutType, status, date, [workoutType+status]',
      })
      .upgrade(async (transaction) => {
        const templatesTable = transaction.table('templates');
        const storedTemplates = await templatesTable.toArray() as unknown[];
        const exercisesByWorkout = new Map<WorkoutType, WorkoutExercise[]>();

        for (const storedTemplate of storedTemplates) {
          if (!isRecord(storedTemplate)) continue;
          const workoutType = parseWorkoutType(
            typeof storedTemplate.workoutType === 'string'
              ? storedTemplate.workoutType
              : typeof storedTemplate.workout_type === 'string'
                ? storedTemplate.workout_type
                : undefined
          );
          if (!workoutType) continue;

          const { template } = normalizeWorkoutTemplate(storedTemplate, workoutType);
          await templatesTable.put(template);
          exercisesByWorkout.set(workoutType, template.exercises);
        }

        const sessionsTable = transaction.table('sessions');
        const storedSessions = await sessionsTable.toArray() as unknown[];
        for (const storedSession of storedSessions) {
          if (!isRecord(storedSession) || typeof storedSession.id !== 'string') continue;
          const workoutType = parseWorkoutType(
            typeof storedSession.workoutType === 'string' ? storedSession.workoutType : undefined
          );
          if (!workoutType) continue;

          const date = typeof storedSession.date === 'string'
            ? storedSession.date
            : new Date().toISOString();
          const templateExercises = exercisesByWorkout.get(workoutType) ?? [];
          const sets = (Array.isArray(storedSession.sets) ? storedSession.sets : [])
            .filter(isRecord)
            .map((storedSet): WorkoutSet => {
              const exerciseName = typeof storedSet.exerciseName === 'string'
                ? storedSet.exerciseName
                : typeof storedSet.exercise === 'string'
                  ? storedSet.exercise
                  : 'Exercício';
              const matchedExercise = templateExercises.find((exercise) => exercise.name === exerciseName);
              return {
                id: typeof storedSet.id === 'string' && storedSet.id ? storedSet.id : createLocalId(),
                ...(typeof storedSet.exerciseId === 'string'
                  ? { exerciseId: storedSet.exerciseId }
                  : matchedExercise
                    ? { exerciseId: matchedExercise.id }
                    : {}),
                exerciseName,
                load: typeof storedSet.load === 'number' ? storedSet.load : 0,
                reps: typeof storedSet.reps === 'number' ? storedSet.reps : 0,
                date: typeof storedSet.date === 'string' ? storedSet.date : date,
              };
            });

          await sessionsTable.put({
            id: storedSession.id,
            workoutType,
            date,
            ...(typeof storedSession.completedAt === 'string'
              ? { completedAt: storedSession.completedAt }
              : {}),
            status: storedSession.status === 'completed' ? 'completed' : 'in_progress',
            sets,
          } satisfies WorkoutSession);
        }
      });
  }
}

export const db = new LogGymDB();
