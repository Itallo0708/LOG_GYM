'use client';

import { useState, useEffect, useRef } from 'react';
import {
  createLocalId,
  db,
  normalizeWorkoutTemplate,
  WorkoutExercise,
  WorkoutSession,
  WorkoutSet,
  WorkoutType,
} from '@/lib/db';
import { Check, Cloud, CloudOff, Dumbbell, ArrowLeft, Plus, RefreshCw, Play, Trash2, Trophy, House, History, Pencil } from 'lucide-react';

function getSetExerciseName(set: WorkoutSet): string {
  return set.exerciseName ?? set.exercise ?? 'Exercício';
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<'train' | 'history'>('train');
  // Estado da Máquina de Estados (1: Seleção de Treino, 2: Novo/Existente, 3: Adicionar Exercício, 4: Registro de Séries)
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);

  // Dados da sessão e exercício
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutType | ''>('');
  const [activeSession, setActiveSession] = useState<WorkoutSession | null>(null);
  const [completionSessionId, setCompletionSessionId] = useState<string | null>(null);
  const [completedWorkoutType, setCompletedWorkoutType] = useState<WorkoutType | ''>('');
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>('');
  const [newExerciseInput, setNewExerciseInput] = useState<string>('');
  const [targetSetsInput, setTargetSetsInput] = useState('3');
  const [targetRepsInput, setTargetRepsInput] = useState('8-12');
  const [restSecondsInput, setRestSecondsInput] = useState('90');
  const [editingExerciseId, setEditingExerciseId] = useState<string | null>(null);
  const [definedExercises, setDefinedExercises] = useState<WorkoutExercise[]>([]);
  const [savedExercises, setSavedExercises] = useState<WorkoutExercise[]>([]);

  // Inputs de série
  const [load, setLoad] = useState<string>('');
  const [reps, setReps] = useState<string>('');
  const [historySessions, setHistorySessions] = useState<WorkoutSession[]>([]);
  const [expandedHistorySession, setExpandedHistorySession] = useState<string | null>(null);
  const [deleteArmedSession, setDeleteArmedSession] = useState<string | null>(null);
  const deleteConfirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lastWorkoutSet, setLastWorkoutSet] = useState<WorkoutSet | null>(null);

  // Status de conexão e sync
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const currentExercise = savedExercises.find((exercise) => exercise.id === selectedExerciseId);

  useEffect(() => {
    const handleStatus = () => setIsOnline(navigator.onLine);
    setIsOnline(navigator.onLine);
    window.addEventListener('online', handleStatus);
    window.addEventListener('offline', handleStatus);
    return () => {
      window.removeEventListener('online', handleStatus);
      window.removeEventListener('offline', handleStatus);
      if (deleteConfirmTimer.current) clearTimeout(deleteConfirmTimer.current);
    };
  }, []);

  useEffect(() => {
    let isCurrent = true;

    const loadLastWorkoutSet = async () => {
      if (!currentExercise || !selectedWorkout) {
        setLastWorkoutSet(null);
        return;
      }

      try {
        const completedSessions = await db.sessions
          .where('[workoutType+status]')
          .equals([selectedWorkout, 'completed'])
          .toArray();
        const previousSet = completedSessions
          .filter((session) => session.id !== activeSession?.id)
          .sort((a, b) => b.date.localeCompare(a.date))
          .flatMap((session) => [...session.sets].reverse())
          .find((set) =>
            set.exerciseId === currentExercise.id ||
            (!set.exerciseId && getSetExerciseName(set) === currentExercise.name)
          ) ?? null;

        if (isCurrent) setLastWorkoutSet(previousSet);
      } catch (error) {
        console.error('Erro ao carregar referência do treino anterior:', error);
        if (isCurrent) setLastWorkoutSet(null);
      }
    };

    void loadLastWorkoutSet();
    return () => {
      isCurrent = false;
    };
  }, [currentExercise, selectedWorkout, activeSession?.id]);

  const handleTabChange = async (tab: 'train' | 'history') => {
    if (tab === 'history') {
      try {
        const sessions = await db.sessions
          .where('status')
          .equals('completed')
          .toArray();
        sessions.sort((a, b) => b.date.localeCompare(a.date));
        setHistorySessions(sessions);
      } catch (error) {
        console.error('Erro ao carregar histórico:', error);
        alert('Não foi possível carregar o histórico.');
        return;
      }
    }
    setActiveTab(tab);
  };

  const handleDeleteHistorySession = async (targetSessionId: string) => {
    if (deleteArmedSession !== targetSessionId) {
      if (deleteConfirmTimer.current) clearTimeout(deleteConfirmTimer.current);
      setDeleteArmedSession(targetSessionId);
      deleteConfirmTimer.current = setTimeout(() => {
        setDeleteArmedSession((current) => current === targetSessionId ? null : current);
        deleteConfirmTimer.current = null;
      }, 3000);
      return;
    }

    if (deleteConfirmTimer.current) clearTimeout(deleteConfirmTimer.current);
    deleteConfirmTimer.current = null;
    setDeleteArmedSession(null);

    try {
      await db.sessions.delete(targetSessionId);
      setHistorySessions((current) => current.filter((session) => session.id !== targetSessionId));
      setExpandedHistorySession((current) => current === targetSessionId ? null : current);
    } catch (error) {
      console.error('Erro ao excluir sessão do histórico:', error);
      alert('Não foi possível excluir esta sessão. Tente novamente.');
    }
  };

  // FASE 1 -> Seleção de Treino
  const handleSelectWorkout = (workoutName: WorkoutType) => {
    setSelectedWorkout(workoutName);
    setStep(2);
  };

  // Abre a edição da lista de exercícios do tipo selecionado.
  const resetExerciseForm = () => {
    setNewExerciseInput('');
    setTargetSetsInput('3');
    setTargetRepsInput('8-12');
    setRestSecondsInput('90');
    setEditingExerciseId(null);
  };

  const handleDefineWorkout = async () => {
    if (!selectedWorkout) return;
    try {
      const storedTemplate = await db.templates.get(selectedWorkout);
      if (storedTemplate) {
        const { template, migrated } = normalizeWorkoutTemplate(storedTemplate, selectedWorkout);
        setDefinedExercises(template.exercises);
        if (migrated) await db.templates.put(template);
      } else {
        setDefinedExercises([]);
      }
      resetExerciseForm();
      setStep(3);
    } catch (error) {
      console.error('Erro ao carregar a ficha para edição:', error);
      alert('Não foi possível carregar a ficha deste treino.');
    }
  };

  const handleEditExercise = (exercise: WorkoutExercise) => {
    setEditingExerciseId(exercise.id);
    setNewExerciseInput(exercise.name);
    setTargetSetsInput(String(exercise.targetSets));
    setTargetRepsInput(exercise.targetReps);
    setRestSecondsInput(String(exercise.restSeconds));
  };

  const handleAddExercise = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newExerciseInput.trim();
    const targetSets = Number(targetSetsInput);
    const restSeconds = Number(restSecondsInput);
    if (!name || !targetRepsInput.trim() || !Number.isInteger(targetSets) || targetSets < 1 ||
        !Number.isInteger(restSeconds) || restSeconds < 0) {
      alert('Informe um nome, uma meta de séries válida, repetições e descanso válido.');
      return;
    }

    const duplicateName = definedExercises.some((exercise) =>
      exercise.id !== editingExerciseId && exercise.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicateName) {
      alert('Já existe um exercício com esse nome na ficha.');
      return;
    }

    const exercise: WorkoutExercise = {
      id: editingExerciseId ?? createLocalId(),
      name,
      targetSets,
      targetReps: targetRepsInput.trim(),
      restSeconds,
    };
    setDefinedExercises((current) => editingExerciseId
      ? current.map((item) => item.id === editingExerciseId ? exercise : item)
      : [...current, exercise]
    );
    resetExerciseForm();
  };

  const handleSaveWorkoutDefinition = async () => {
    if (!selectedWorkout || definedExercises.length === 0) return;
    try {
      await db.templates.put({
        workoutType: selectedWorkout,
        exercises: definedExercises,
      });
      setSavedExercises(definedExercises);
      if (!definedExercises.some((exercise) => exercise.id === selectedExerciseId)) {
        setSelectedExerciseId(definedExercises[0].id);
      }
      setStep(2);
    } catch (error) {
      console.error('Erro ao salvar a ficha de treino:', error);
      alert('Não foi possível salvar a ficha neste dispositivo.');
    }
  };

  // Carrega a última definição do tipo selecionado e reabre sua sessão local em andamento.
  const handleTrain = async () => {
    if (!selectedWorkout) return;
    try {
      const storedTemplate = await db.templates.get(selectedWorkout);
      if (!storedTemplate) {
        alert(`Ainda não há exercícios definidos para ${selectedWorkout}. Use "Definir novo treino" primeiro.`);
        return;
      }

      const { template, migrated } = normalizeWorkoutTemplate(storedTemplate, selectedWorkout);
      if (template.exercises.length === 0) {
        alert(`Ainda não há exercícios definidos para ${selectedWorkout}. Use "Definir novo treino" primeiro.`);
        return;
      }
      if (migrated) await db.templates.put(template);
      setSavedExercises(template.exercises);
      const currentSession = await db.transaction('rw', db.sessions, async () => {
        const existingSession = await db.sessions
          .where('[workoutType+status]')
          .equals([selectedWorkout, 'in_progress'])
          .first();
        if (existingSession) return existingSession;

        const newSession: WorkoutSession = {
          id: createLocalId(),
          workoutType: selectedWorkout,
          date: new Date().toISOString(),
          status: 'in_progress',
          sets: [],
        };
        await db.sessions.add(newSession);
        return newSession;
      });
      setActiveSession(currentSession);
      const lastExerciseId = [...currentSession.sets].reverse().map((set) =>
        template.exercises.find((exercise) =>
          set.exerciseId === exercise.id ||
          (!set.exerciseId && getSetExerciseName(set) === exercise.name)
        )?.id
      ).find((id) => id !== undefined);
      setSelectedExerciseId(lastExerciseId ?? template.exercises[0].id);
      setLoad('');
      setReps('');
      setStep(4);
    } catch (error) {
      console.error('Erro ao carregar ou iniciar sessão:', error);
      alert('Não foi possível iniciar o treino neste dispositivo.');
    }
  };

  // FASE 4 -> Salvar Série
  const handleSaveSet = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeSession || !load || !reps || !currentExercise) return;

    const newSet: WorkoutSet = {
      id: createLocalId(),
      exerciseId: currentExercise.id,
      exerciseName: currentExercise.name,
      load: parseFloat(load),
      reps: parseInt(reps, 10),
      date: new Date().toISOString(),
    };

    try {
      const updatedSession = await db.transaction('rw', db.sessions, async () => {
        const storedSession = await db.sessions.get(activeSession.id);
        if (!storedSession || storedSession.status !== 'in_progress') {
          throw new Error('A sessão ativa não foi encontrada no IndexedDB.');
        }
        const nextSession = { ...storedSession, sets: [...storedSession.sets, newSet] };
        await db.sessions.put(nextSession);
        return nextSession;
      });
      setActiveSession(updatedSession);
      setLoad('');
      setReps('');
    } catch (error) {
      console.error('Erro ao salvar série localmente:', error);
      alert('Não foi possível salvar a série neste dispositivo.');
    }
  };

  const handleDeleteSet = async (targetSet: WorkoutSet) => {
    if (!activeSession) return;
    try {
      const updatedSession = await db.transaction('rw', db.sessions, async () => {
        const storedSession = await db.sessions.get(activeSession.id);
        if (!storedSession || storedSession.status !== 'in_progress') {
          throw new Error('A sessão ativa não foi encontrada no IndexedDB.');
        }
        const nextSession = {
          ...storedSession,
          sets: storedSession.sets.filter((set) => set.id !== targetSet.id),
        };
        await db.sessions.put(nextSession);
        return nextSession;
      });
      setActiveSession(updatedSession);
    } catch (error) {
      console.error('Erro ao excluir série:', error);
      alert('Não foi possível excluir a série. Tente novamente.');
    }
  };

  // FASE FINAL -> Finalizar e Sincronizar com Supabase
  const handleFinalizeAndSync = async () => {
    if (!activeSession || activeSession.sets.length === 0) {
      alert('Registre ao menos uma série antes de finalizar o treino.');
      return;
    }

    setIsSyncing(true);
    try {
      const currentSession = await db.sessions.get(activeSession.id);
      if (!currentSession || currentSession.status !== 'in_progress') {
        throw new Error('A sessão ativa não foi encontrada no IndexedDB.');
      }

      const completedSession: WorkoutSession = {
        ...currentSession,
        status: 'completed',
        completedAt: new Date().toISOString(),
      };
      await db.sessions.put(completedSession);

      setCompletionSessionId(completedSession.id);
      setCompletedWorkoutType(completedSession.workoutType);
      setSelectedWorkout('');
      setActiveSession(null);
      setSelectedExerciseId('');
      setDefinedExercises([]);
      setSavedExercises([]);
      setNewExerciseInput('');
      setTargetSetsInput('3');
      setTargetRepsInput('8-12');
      setRestSecondsInput('90');
      setEditingExerciseId(null);
      setLoad('');
      setReps('');
      setLastWorkoutSet(null);
      setHistorySessions((current) => [completedSession, ...current.filter((session) => session.id !== completedSession.id)]);
      setStep(5);
    } catch (err) {
      console.error('Erro ao finalizar treino:', err);
      alert('Não foi possível salvar a sessão concluída neste dispositivo.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleReturnToMenu = () => {
    setCompletionSessionId(null);
    setCompletedWorkoutType('');
    setSelectedWorkout('');
    setActiveSession(null);
    setSelectedExerciseId('');
    setDefinedExercises([]);
    setSavedExercises([]);
    setNewExerciseInput('');
    setTargetSetsInput('3');
    setTargetRepsInput('8-12');
    setRestSecondsInput('90');
    setEditingExerciseId(null);
    setLoad('');
    setReps('');
    setStep(1);
  };

  const handleResumeCompletedWorkout = async () => {
    if (!completionSessionId) return;
    try {
      const completedSession = await db.sessions.get(completionSessionId);
      if (!completedSession) {
        throw new Error('A sessão concluída não foi encontrada no IndexedDB.');
      }
      const resumedSession: WorkoutSession = {
        id: completedSession.id,
        workoutType: completedSession.workoutType,
        date: completedSession.date,
        status: 'in_progress',
        sets: completedSession.sets,
      };
      await db.sessions.put(resumedSession);

      const storedTemplate = await db.templates.get(resumedSession.workoutType);
      const normalizedTemplate = storedTemplate
        ? normalizeWorkoutTemplate(storedTemplate, resumedSession.workoutType)
        : null;
      const template = normalizedTemplate?.template ?? {
        workoutType: resumedSession.workoutType,
        exercises: [],
      };
      if (normalizedTemplate?.migrated) await db.templates.put(template);
      setSelectedWorkout(resumedSession.workoutType);
      setSavedExercises(template.exercises);
      setActiveSession(resumedSession);
      const lastExerciseId = [...resumedSession.sets].reverse().map((set) =>
        template.exercises.find((exercise) =>
          set.exerciseId === exercise.id ||
          (!set.exerciseId && getSetExerciseName(set) === exercise.name)
        )?.id
      ).find((id) => id !== undefined);
      setSelectedExerciseId(lastExerciseId ?? template.exercises[0]?.id ?? '');
      setLoad('');
      setReps('');
      setCompletionSessionId(null);
      setCompletedWorkoutType('');
      setHistorySessions((current) => current.filter((session) => session.id !== resumedSession.id));
      setStep(4);
    } catch (error) {
      console.error('Erro ao reabrir treino concluído:', error);
      alert('Não foi possível voltar a este treino.');
    }
  };

  const currentExerciseLogs = activeSession?.sets.filter((set) =>
    currentExercise && (
      set.exerciseId === currentExercise.id ||
      (!set.exerciseId && getSetExerciseName(set) === currentExercise.name)
    )
  ) ?? [];
  const historyCards = historySessions.map((session) => {
    const date = new Date(session.date);
    const exercises = session.sets.reduce((groups, set) => {
      const exerciseName = getSetExerciseName(set);
      const key = set.exerciseId ?? `name:${exerciseName}`;
      const group = groups.get(key) ?? { name: exerciseName, sets: [] as WorkoutSet[] };
      group.sets.push(set);
      groups.set(key, group);
      return groups;
    }, new Map<string, { name: string; sets: WorkoutSet[] }>());
    return {
      sessionId: session.id,
      workoutType: `Treino ${session.workoutType}`,
      dateLabel: !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(date)
        : 'Data indisponível',
      exerciseCount: exercises.size,
      exercises: Array.from(exercises.values()),
    };
  });

  return (
    <div className="flex flex-col h-full min-h-screen bg-zinc-950 text-zinc-100">
      {/* Cabeçalho Fixo */}
      <header className="sticky top-0 bg-zinc-900/90 backdrop-blur-md p-4 border-b border-zinc-800 flex justify-between items-center z-10">
        <div className="flex items-center gap-2">
          {step > 1 && step < 5 && (
            <button
              onClick={() => setStep((prev) => (prev - 1) as 1 | 2 | 3 | 4)}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors"
              title="Voltar"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <h1 className="text-xl font-bold tracking-tight">
            LOG GYM {(selectedWorkout || (step === 5 ? completedWorkoutType : '')) && (
              <span className="text-blue-500 font-medium"> • Treino {selectedWorkout || completedWorkoutType}</span>
            )}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-zinc-800 border border-zinc-700 flex items-center gap-1.5">
            {isOnline ? (
              <>
                <Cloud className="text-emerald-500" size={16} />
                <span className="text-emerald-400">Online</span>
              </>
            ) : (
              <>
                <CloudOff className="text-rose-500" size={16} />
                <span className="text-rose-400">Offline</span>
              </>
            )}
          </span>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <div className="p-4 space-y-6 flex-1 max-w-md w-full mx-auto pb-28">
        {activeTab === 'train' ? (
          <>
        
        {/* FASE 1: Seleção de Treino */}
        {step === 1 && (
          <div className="space-y-6 pt-4">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold">Selecione o Treino</h2>
              <p className="text-sm text-zinc-400">Qual o seu treino de hoje?</p>
            </div>

            <div className="space-y-4">
              {(['A', 'B', 'C'] as const).map((workout) => (
                <button
                  key={workout}
                  onClick={() => handleSelectWorkout(workout)}
                  className="w-full bg-zinc-900 border border-zinc-800 hover:border-blue-500/50 p-6 rounded-2xl text-left transition-all hover:bg-zinc-800/80 group shadow-lg flex justify-between items-center"
                >
                  <div>
                    <span className="text-2xl font-bold block text-zinc-100 group-hover:text-blue-400 transition-colors">
                      Treino {workout}
                    </span>
                    <span className="text-xs text-zinc-500">Registrar sessão em andamento</span>
                  </div>
                  <Play className="text-zinc-600 group-hover:text-blue-500 transition-colors" size={24} />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FASE 2: Novo ou Existente */}
        {step === 2 && (
          <div className="space-y-6 pt-4">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold text-blue-400">Treino {selectedWorkout}</h2>
              <p className="text-sm text-zinc-400">Defina os exercícios do treino ou comece a treinar com a última lista salva.</p>
            </div>

            <div className="space-y-4">
              <button
                onClick={handleDefineWorkout}
                className="w-full bg-blue-600 hover:bg-blue-500 p-5 rounded-xl font-bold text-lg text-white transition-all shadow-lg shadow-blue-900/20 flex items-center justify-center gap-2"
              >
                <Plus size={22} />
                Definir novo treino
              </button>

              <button
                onClick={handleTrain}
                className="w-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 p-5 rounded-xl font-semibold text-lg text-zinc-200 transition-all flex items-center justify-center gap-2"
              >
                <RefreshCw size={20} />
                Treinar
              </button>
            </div>
          </div>
        )}

        {/* FASE 3: Adicionar Exercício */}
        {step === 3 && (
          <div className="space-y-6 pt-4">
            <div className="bg-zinc-900 border border-zinc-800 p-6 rounded-2xl shadow-xl space-y-4">
              <h2 className="text-xl font-bold flex items-center gap-2 text-zinc-100">
                <Dumbbell className="text-blue-500" /> Definir Treino {selectedWorkout}
              </h2>
              <p className="text-sm text-zinc-400">Adicione todos os exercícios que fazem parte deste treino. A lista ficará salva neste dispositivo.</p>

              <form onSubmit={handleAddExercise} className="space-y-4">
                <label className="block space-y-2">
                  <span className="text-sm font-medium text-zinc-300">Nome do exercício</span>
                  <input
                    type="text"
                    placeholder="Ex: Supino Reto"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-4 text-lg font-medium text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={newExerciseInput}
                    onChange={(e) => setNewExerciseInput(e.target.value)}
                    autoFocus
                  />
                </label>
                <div className="grid grid-cols-3 gap-3">
                  <label className="space-y-2">
                    <span className="text-sm font-medium text-zinc-300">Séries</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-3 text-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      value={targetSetsInput}
                      onChange={(e) => setTargetSetsInput(e.target.value)}
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm font-medium text-zinc-300">Repetições</span>
                    <input
                      type="text"
                      placeholder="8-12"
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-3 text-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      value={targetRepsInput}
                      onChange={(e) => setTargetRepsInput(e.target.value)}
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm font-medium text-zinc-300">Descanso (s)</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-3 text-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      value={restSecondsInput}
                      onChange={(e) => setRestSecondsInput(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={!newExerciseInput.trim() || !targetRepsInput.trim()}
                  className="w-full rounded-xl bg-blue-600 p-4 text-lg font-bold text-white shadow-lg transition-colors hover:bg-blue-500 disabled:opacity-50"
                >
                  {editingExerciseId ? 'Salvar alterações' : 'Adicionar à lista'}
                </button>
                {editingExerciseId && (
                  <button
                    type="button"
                    onClick={resetExerciseForm}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-3 font-semibold text-zinc-300 transition-colors hover:bg-zinc-700"
                  >
                    Cancelar edição
                  </button>
                )}
              </form>

              {definedExercises.length > 0 && (
                <ol className="space-y-2">
                  {definedExercises.map((exercise, index) => (
                    <li key={exercise.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-700 bg-zinc-800 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-100">{index + 1}. {exercise.name}</p>
                        <p className="mt-1 text-xs text-zinc-400">
                          Meta: {exercise.targetSets} x {exercise.targetReps} · Descanso: {exercise.restSeconds}s
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() => handleEditExercise(exercise)}
                          aria-label={`Editar ${exercise.name}`}
                          className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-blue-400"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDefinedExercises((current) => current.filter((item) => item.id !== exercise.id));
                            if (editingExerciseId === exercise.id) resetExerciseForm();
                          }}
                          aria-label={`Remover ${exercise.name}`}
                          className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-rose-400"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              <button
                type="button"
                onClick={handleSaveWorkoutDefinition}
                disabled={definedExercises.length === 0}
                className="w-full rounded-xl bg-emerald-600 p-4 text-lg font-bold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                Salvar definição
              </button>
            </div>
          </div>
        )}

        {/* FASE 4: Registro de Séries (Card do Exercício) */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow-xl space-y-6">
              
              <div className="flex justify-between items-center border-b border-zinc-800 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 text-2xl font-bold text-zinc-100">
                    <Dumbbell className="shrink-0 text-blue-500" /> {currentExercise?.name ?? 'Exercício'}
                  </h2>
                  {currentExercise && (
                    <p className="mt-2 text-sm text-zinc-400">
                      Meta: {currentExercise.targetSets} x {currentExercise.targetReps} · Descanso: {currentExercise.restSeconds}s
                    </p>
                  )}
                </div>
                <button
                  onClick={() => {
                    setDefinedExercises(savedExercises);
                    resetExerciseForm();
                    setStep(3);
                  }}
                  className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold px-3 py-2 rounded-lg border border-zinc-700 transition-colors flex items-center gap-1"
                >
                  Editar lista
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Exercícios do Treino {selectedWorkout}</p>
                <div className="flex flex-wrap gap-2">
                  {savedExercises.map((exercise) => (
                    <button
                      key={exercise.id}
                      type="button"
                      onClick={() => {
                        setSelectedExerciseId(exercise.id);
                        setLoad('');
                        setReps('');
                      }}
                      className={`rounded-full border px-3 py-2 text-sm font-semibold transition-colors ${
                        selectedExerciseId === exercise.id
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {exercise.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Séries Concluídas ({currentExerciseLogs.length})
                </span>
                {currentExerciseLogs.length === 0 ? (
                  <p className="text-sm text-zinc-500 italic py-1">Nenhuma série registrada para este exercício.</p>
                ) : (
                  <div className="space-y-2">
                    {currentExerciseLogs.map((log, index) => (
                      <div
                        key={log.id || index}
                        className="flex justify-between items-center bg-zinc-800/80 p-3.5 rounded-xl border border-zinc-700/60"
                      >
                        <span className="font-semibold text-zinc-200">
                          Série {index + 1}: <span className="text-blue-400">{log.load} kg</span> ×{' '}
                          <span className="text-blue-400">{log.reps} reps</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold">
                            <Check size={18} className="text-emerald-500" />
                            <span>Concluída</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteSet(log)}
                            aria-label={`Excluir série ${index + 1}`}
                            title="Excluir série"
                            className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-red-500"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveSet} className="space-y-4 pt-2 border-t border-zinc-800">
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-zinc-400 mb-1 block">Carga (kg)</label>
                    {lastWorkoutSet && (
                      <p className="mb-2 text-sm italic text-zinc-400">
                        Último treino: {lastWorkoutSet.load} kg x {lastWorkoutSet.reps} reps
                      </p>
                    )}
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      placeholder="0"
                      className="w-full p-4 bg-zinc-800 border border-zinc-700 rounded-xl text-2xl font-bold text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      value={load}
                      onChange={(e) => setLoad(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-zinc-400 mb-1 block">Repetições</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      placeholder="0"
                      className="w-full p-4 bg-zinc-800 border border-zinc-700 rounded-xl text-2xl font-bold text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      value={reps}
                      onChange={(e) => setReps(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!load || !reps}
                  className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 p-5 rounded-xl text-lg font-bold text-white transition-colors shadow-lg shadow-blue-900/20"
                >
                  Salvar Série
                </button>
              </form>
            </div>

            <button
              onClick={handleFinalizeAndSync}
              disabled={isSyncing}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 p-5 rounded-xl text-lg font-bold text-white transition-all shadow-lg shadow-emerald-900/20"
            >
              {isSyncing ? 'Sincronizando...' : 'Finalizar e Sincronizar'}
            </button>
          </div>
        )}

        {step === 5 && (
          <section className="flex min-h-[70vh] flex-col items-center justify-center space-y-8 text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10">
              <Trophy className="text-emerald-400" size={48} aria-hidden="true" />
            </div>

            <div className="space-y-3">
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-400">Treino concluído</p>
              <h2 className="text-3xl font-extrabold">Parabéns!</h2>
              <p className="text-zinc-400">
                Você concluiu o Treino {completedWorkoutType}. Excelente trabalho hoje!
              </p>
            </div>

            <div className="w-full space-y-3">
              <button
                type="button"
                onClick={handleReturnToMenu}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 p-5 text-lg font-bold text-white shadow-lg transition-colors hover:bg-blue-500"
              >
                <House size={21} />
                Voltar ao menu principal
              </button>
              <button
                type="button"
                onClick={() => void handleResumeCompletedWorkout()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 p-4 font-semibold text-zinc-200 transition-colors hover:bg-zinc-700"
              >
                <Dumbbell size={19} />
                Voltar ao treino
              </button>
            </div>
          </section>
        )}

          </>
        ) : (
          <section className="space-y-5 pt-4">
            <div>
              <h2 className="text-2xl font-bold">Histórico</h2>
              <p className="mt-1 text-sm text-zinc-400">Séries registradas neste dispositivo.</p>
            </div>
            {historyCards.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center text-sm text-zinc-400">
                Ainda não há treinos registrados.
              </div>
            ) : (
              <div>
                {historyCards.map((card) => (
                  <article key={card.sessionId} className="mb-3 overflow-hidden rounded-xl border border-zinc-700/70 bg-zinc-800/50">
                    <div className="flex items-stretch">
                    <button
                      type="button"
                      onClick={() => setExpandedHistorySession((current) => current === card.sessionId ? null : card.sessionId)}
                      aria-expanded={expandedHistorySession === card.sessionId}
                      className="flex-1 p-4 text-left transition-colors hover:bg-zinc-800"
                    >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm text-zinc-400">{card.dateLabel}</p>
                        <h3 className="mt-1 text-lg font-bold text-zinc-100">{card.workoutType}</h3>
                      </div>
                      <Dumbbell className="shrink-0 text-blue-400" size={21} />
                    </div>
                    <p className="mt-3 text-sm text-zinc-300">
                      {card.exerciseCount} {card.exerciseCount === 1 ? 'exercício concluído' : 'exercícios concluídos'}
                    </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteHistorySession(card.sessionId)}
                      aria-label={deleteArmedSession === card.sessionId ? 'Toque novamente para excluir a sessão' : 'Excluir sessão do histórico'}
                      title={deleteArmedSession === card.sessionId ? 'Toque novamente em até 3 segundos para excluir' : 'Toque duas vezes para excluir'}
                      className={`flex shrink-0 flex-col items-center justify-center gap-1 border-l border-zinc-700/70 px-3 transition-colors ${
                        deleteArmedSession === card.sessionId
                          ? 'bg-red-950/40 text-red-500'
                          : 'text-zinc-500 hover:bg-zinc-800 hover:text-red-500'
                      }`}
                    >
                      <Trash2 size={19} />
                      {deleteArmedSession === card.sessionId && (
                        <span className="max-w-16 text-center text-[10px] leading-tight">Toque novamente</span>
                      )}
                    </button>
                    </div>
                    {expandedHistorySession === card.sessionId && (
                      <div className="space-y-3 border-t border-zinc-700/70 p-4">
                        {card.exercises.map(({ name, sets }) => (
                          <section key={`${card.sessionId}-${sets[0]?.exerciseId ?? name}`} className="rounded-lg border border-zinc-700 bg-zinc-900/70 p-3">
                            <h4 className="font-semibold text-zinc-100">{name}</h4>
                            <ul className="mt-2 space-y-2">
                              {sets.map((log, index) => (
                                <li key={log.id ?? `${name}-${index}`} className="flex items-center justify-between text-sm">
                                  <span className="text-zinc-400">Série {index + 1}</span>
                                  <span className="font-medium text-zinc-200">{log.load} kg × {log.reps} reps</span>
                                </li>
                              ))}
                            </ul>
                          </section>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <nav className="fixed bottom-0 z-20 w-full border-t border-zinc-800 bg-zinc-900/95 px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center justify-around">
          <button
            type="button"
            onClick={() => setActiveTab('train')}
            aria-current={activeTab === 'train' ? 'page' : undefined}
            className={`flex min-w-24 flex-col items-center gap-1 transition-colors ${activeTab === 'train' ? 'text-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            <Dumbbell size={23} />
            <span className="text-xs font-bold">Treinar</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTabChange('history')}
            aria-current={activeTab === 'history' ? 'page' : undefined}
            className={`flex min-w-24 flex-col items-center gap-1 transition-colors ${activeTab === 'history' ? 'text-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            <History size={23} />
            <span className="text-xs font-bold">Histórico</span>
          </button>
        </div>
      </nav>
    </div>
  );
}