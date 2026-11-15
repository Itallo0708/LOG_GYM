'use client';

import { useState, useEffect, useRef } from 'react';
import { db, SetLog, WorkoutSession } from '@/lib/db';
import { Check, Cloud, CloudOff, Dumbbell, ArrowLeft, Plus, RefreshCw, Play, Trash2, Trophy, House, History } from 'lucide-react';

export default function Home() {
  const [activeTab, setActiveTab] = useState<'train' | 'history'>('train');
  // Estado da Máquina de Estados (1: Seleção de Treino, 2: Novo/Existente, 3: Adicionar Exercício, 4: Registro de Séries)
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);

  // Dados da sessão e exercício
  const [selectedWorkout, setSelectedWorkout] = useState<string>('');
  const [sessionId, setSessionId] = useState<string>('');
  const [exerciseName, setExerciseName] = useState<string>('');
  const [newExerciseInput, setNewExerciseInput] = useState<string>('');
  const [definedExercises, setDefinedExercises] = useState<string[]>([]);
  const [savedExerciseNames, setSavedExerciseNames] = useState<string[]>([]);

  // Inputs de série
  const [load, setLoad] = useState<string>('');
  const [reps, setReps] = useState<string>('');
  const [logs, setLogs] = useState<SetLog[]>([]);
  const [historyLogs, setHistoryLogs] = useState<SetLog[]>([]);
  const [historySessions, setHistorySessions] = useState<WorkoutSession[]>([]);
  const [expandedHistorySession, setExpandedHistorySession] = useState<string | null>(null);
  const [deleteArmedSession, setDeleteArmedSession] = useState<string | null>(null);
  const deleteConfirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lastWorkoutSet, setLastWorkoutSet] = useState<SetLog | null>(null);

  // Status de conexão e sync
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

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
      if (!exerciseName || !selectedWorkout) {
        setLastWorkoutSet(null);
        return;
      }

      try {
        const exerciseLogs = await db.setLogs
          .where('exercise_name')
          .equals(exerciseName)
          .toArray();
        const previousSet = exerciseLogs
          .filter((log) => log.workout_type === selectedWorkout && log.session_id !== sessionId)
          .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))[0] ?? null;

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
  }, [exerciseName, selectedWorkout, sessionId]);

  // Carregar histórico de logs da sessão atual
  const loadLogs = async (currentSessId: string) => {
    if (!currentSessId) return;
    const allLogs = await db.setLogs.where('session_id').equals(currentSessId).toArray();
    setLogs(allLogs);
  };

  const handleTabChange = async (tab: 'train' | 'history') => {
    if (tab === 'history') {
      try {
        const allLogs = await db.setLogs.toArray();
        allLogs.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
        setHistoryLogs(allLogs);
        const sessions = await db.workoutSessions.toArray();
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
      await db.transaction('rw', db.setLogs, db.workoutSessions, async () => {
        await db.setLogs.where('session_id').equals(targetSessionId).delete();
        await db.workoutSessions.delete(targetSessionId);
      });
      setHistoryLogs((current) => current.filter((log) => log.session_id !== targetSessionId));
      setHistorySessions((current) => current.filter((session) => session.id !== targetSessionId));
      setLogs((current) => current.filter((log) => log.session_id !== targetSessionId));
      setExpandedHistorySession((current) => current === targetSessionId ? null : current);
    } catch (error) {
      console.error('Erro ao excluir sessão do histórico:', error);
      alert('Não foi possível excluir esta sessão. Tente novamente.');
    }
  };

  // FASE 1 -> Seleção de Treino
  const handleSelectWorkout = (workoutName: string) => {
    setSelectedWorkout(workoutName);
    setStep(2);
  };

  // Abre a edição da lista de exercícios do tipo selecionado.
  const handleDefineWorkout = () => {
    setDefinedExercises([]);
    setNewExerciseInput('');
    setStep(3);
  };

  const handleAddExercise = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newExerciseInput.trim();
    if (!name || definedExercises.some((exercise) => exercise.toLowerCase() === name.toLowerCase())) return;
    setDefinedExercises((current) => [...current, name]);
    setNewExerciseInput('');
  };

  const handleSaveWorkoutDefinition = async () => {
    if (!selectedWorkout || definedExercises.length === 0) return;
    await db.workoutDefinitions.put({
      workout_type: selectedWorkout,
      exercise_names: definedExercises,
      updated_at: new Date().toISOString(),
    });
    setSavedExerciseNames(definedExercises);
    setStep(2);
  };

  // Carrega a última definição do tipo selecionado e reabre sua sessão local em andamento.
  const handleTrain = async () => {
    if (!selectedWorkout) return;
    const definition = await db.workoutDefinitions.get(selectedWorkout);
    if (!definition || definition.exercise_names.length === 0) {
      alert(`Ainda não há exercícios definidos para ${selectedWorkout}. Use "Definir novo treino" primeiro.`);
      return;
    }

    setSavedExerciseNames(definition.exercise_names);
    const sessions = await db.workoutSessions.where('workout_type').equals(selectedWorkout).toArray();
    const activeSession = sessions
      .filter((session) => !session.finished_at)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
    const currentSession = activeSession ?? {
      id: `session_${Date.now()}`,
      workout_type: selectedWorkout,
      started_at: new Date().toISOString(),
    };

    if (!activeSession) await db.workoutSessions.put(currentSession);
    setSessionId(currentSession.id);
    const sessionLogs = await db.setLogs.where('session_id').equals(currentSession.id).toArray();
    setLogs(sessionLogs);
    const lastExercise = [...sessionLogs].reverse().find((log) =>
      definition.exercise_names.includes(log.exercise_name)
    )?.exercise_name;
    setExerciseName(lastExercise ?? definition.exercise_names[0]);
    setStep(4);
  };

  // FASE 4 -> Salvar Série
  const handleSaveSet = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!load || !reps || !exerciseName) return;

    const currentSessId = sessionId || `session_${Date.now()}`;
    if (!sessionId) setSessionId(currentSessId);

    await db.setLogs.add({
      session_id: currentSessId,
      workout_type: selectedWorkout,
      exercise_name: exerciseName,
      load: parseFloat(load),
      reps: parseInt(reps, 10),
    });

    setLoad('');
    setReps('');
    await loadLogs(currentSessId);
  };

  const handleDeleteSet = async (log: SetLog) => {
    if (log.id === undefined) {
      alert('Não foi possível identificar esta série para exclusão.');
      return;
    }

    try {
      await db.setLogs.delete(log.id);
      setLogs((currentLogs) => currentLogs.filter((currentLog) => currentLog.id !== log.id));
    } catch (error) {
      console.error('Erro ao excluir série:', error);
      alert('Não foi possível excluir a série. Tente novamente.');
    }
  };

  // FASE FINAL -> Finalizar e Sincronizar com Supabase
  const handleFinalizeAndSync = async () => {
    setIsSyncing(true);
    try {
      const currentSessId = sessionId;
      const sessionLogs = currentSessId 
        ? await db.setLogs.where('session_id').equals(currentSessId).toArray()
        : await db.setLogs.toArray();

      if (sessionLogs.length === 0) {
        alert('Nenhuma série para sincronizar neste treino.');
        setIsSyncing(false);
        return;
      }

      console.log('Sincronizando séries para o Supabase:', sessionLogs);

      // Aguarda a escolha do usuário antes de marcar a sessão como finalizada,
      // permitindo retomar o treino em caso de toque acidental.
      setStep(5);
    } catch (err) {
      console.error('Erro ao finalizar treino:', err);
      alert('Não foi possível finalizar o treino.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleReturnToMenu = async () => {
    if (sessionId) {
      const session = await db.workoutSessions.get(sessionId);
      if (session) {
        await db.workoutSessions.put({ ...session, finished_at: new Date().toISOString() });
      }
    }

      setStep(1);
      setSelectedWorkout('');
      setSessionId('');
      setExerciseName('');
      setLogs([]);
      setLoad('');
      setReps('');
  };

  const currentExerciseLogs = logs.filter((log) => log.exercise_name === exerciseName);
  const sessionById = new Map(historySessions.map((session) => [session.id, session]));
  const historyCards = Array.from(
    historyLogs.reduce((groups, log) => {
      const group = groups.get(log.session_id) ?? [];
      group.push(log);
      groups.set(log.session_id, group);
      return groups;
    }, new Map<string, SetLog[]>())
  ).map(([sessionId, sessionLogs]) => {
    const session = sessionById.get(sessionId);
    const timestampFromId = /^session_(\d+)$/.exec(sessionId)?.[1];
    const date = session?.started_at
      ? new Date(session.started_at)
      : timestampFromId
        ? new Date(Number(timestampFromId))
        : null;

    return {
      sessionId,
      workoutType: session?.workout_type ?? sessionLogs.find((log) => log.workout_type)?.workout_type ?? 'Treino',
      dateLabel: date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(date)
        : 'Data indisponível',
      exerciseCount: new Set(sessionLogs.map((log) => log.exercise_name)).size,
      exercises: Array.from(
        sessionLogs.reduce((groups, log) => {
          const group = groups.get(log.exercise_name) ?? [];
          group.push(log);
          groups.set(log.exercise_name, group);
          return groups;
        }, new Map<string, SetLog[]>())
      ),
      sortDate: date?.getTime() ?? 0,
    };
  }).sort((a, b) => b.sortDate - a.sortDate);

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
            LOG GYM {selectedWorkout && <span className="text-blue-500 font-medium"> • {selectedWorkout}</span>}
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
              {['Treino A', 'Treino B', 'Treino C'].map((workout) => (
                <button
                  key={workout}
                  onClick={() => handleSelectWorkout(workout)}
                  className="w-full bg-zinc-900 border border-zinc-800 hover:border-blue-500/50 p-6 rounded-2xl text-left transition-all hover:bg-zinc-800/80 group shadow-lg flex justify-between items-center"
                >
                  <div>
                    <span className="text-2xl font-bold block text-zinc-100 group-hover:text-blue-400 transition-colors">
                      {workout}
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
              <h2 className="text-2xl font-bold text-blue-400">{selectedWorkout}</h2>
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
                <Dumbbell className="text-blue-500" /> Definir {selectedWorkout}
              </h2>
              <p className="text-sm text-zinc-400">Adicione todos os exercícios que fazem parte deste treino. A lista ficará salva neste dispositivo.</p>

              <form onSubmit={handleAddExercise} className="space-y-4">
                <input
                  type="text"
                  placeholder="Ex: Supino Reto"
                  className="w-full p-4 bg-zinc-800 border border-zinc-700 rounded-xl text-lg font-medium text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={newExerciseInput}
                  onChange={(e) => setNewExerciseInput(e.target.value)}
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!newExerciseInput.trim()}
                  className="w-full bg-blue-600 disabled:opacity-50 hover:bg-blue-500 p-4 rounded-xl font-bold text-lg text-white transition-colors shadow-lg"
                >
                  Adicionar à lista
                </button>
              </form>

              {definedExercises.length > 0 && (
                <ol className="space-y-2">
                  {definedExercises.map((exercise, index) => (
                    <li key={`${exercise}-${index}`} className="flex items-center justify-between rounded-xl border border-zinc-700 bg-zinc-800 p-3">
                      <span className="text-sm font-medium text-zinc-100">{index + 1}. {exercise}</span>
                      <button
                        type="button"
                        onClick={() => setDefinedExercises((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        aria-label={`Remover ${exercise}`}
                        className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                      >
                        <Trash2 size={18} />
                      </button>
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
                <h2 className="text-2xl font-bold flex items-center gap-2 text-zinc-100">
                  <Dumbbell className="text-blue-500" /> {exerciseName}
                </h2>
                <button
                  onClick={() => {
                    setDefinedExercises(savedExerciseNames);
                    setNewExerciseInput('');
                    setStep(3);
                  }}
                  className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold px-3 py-2 rounded-lg border border-zinc-700 transition-colors flex items-center gap-1"
                >
                  Editar lista
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Exercícios do {selectedWorkout}</p>
                <div className="flex flex-wrap gap-2">
                  {savedExerciseNames.map((exercise) => (
                    <button
                      key={exercise}
                      type="button"
                      onClick={() => {
                        setExerciseName(exercise);
                        setLoad('');
                        setReps('');
                      }}
                      className={`rounded-full border px-3 py-2 text-sm font-semibold transition-colors ${
                        exerciseName === exercise
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {exercise}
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
                Você concluiu o {selectedWorkout}. Excelente trabalho hoje!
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
                onClick={() => setStep(4)}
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
                        {card.exercises.map(([exerciseName, exerciseLogs]) => (
                          <section key={exerciseName} className="rounded-lg border border-zinc-700 bg-zinc-900/70 p-3">
                            <h4 className="font-semibold text-zinc-100">{exerciseName}</h4>
                            <ul className="mt-2 space-y-2">
                              {exerciseLogs.map((log, index) => (
                                <li key={log.id ?? `${exerciseName}-${index}`} className="flex items-center justify-between text-sm">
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