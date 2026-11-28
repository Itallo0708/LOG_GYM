import Dexie, { Table } from 'dexie';

export type WorkoutType = 'A' | 'B' | 'C';
export type WorkoutStatus = 'in_progress' | 'completed';

export interface WorkoutSet {
  id: string;
  exerciseName: string;
  load: number;
  reps: number;
  date: string;
}

export interface WorkoutTemplate {
  workoutType: WorkoutType;
  exerciseNames: string[];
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
  }
}

export const db = new LogGymDB();
