import Dexie, { Table } from 'dexie';

export interface SetLog {
  id?: number;
  session_id: string;
  workout_type?: string;
  exercise_name: string;
  load: number;
  reps: number;
}

export interface WorkoutDefinition {
  workout_type: string;
  exercise_names: string[];
  updated_at: string;
}

export interface WorkoutSession {
  id: string;
  workout_type: string;
  started_at: string;
  finished_at?: string;
}

export class LogGymDB extends Dexie {
  setLogs!: Table<SetLog>;
  workoutDefinitions!: Table<WorkoutDefinition, string>;
  workoutSessions!: Table<WorkoutSession, string>;

  constructor() {
    super('LogGymDB');
    this.version(1).stores({
      setLogs: '++id, session_id, exercise_name'
    });
    this.version(2).stores({
      setLogs: '++id, session_id, exercise_name, workout_type',
      workoutDefinitions: '&workout_type, updated_at',
      workoutSessions: '&id, workout_type, started_at, finished_at'
    });
  }
}

export const db = new LogGymDB();