'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  collection,
  getDocs,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  setDoc,
  onSnapshot,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { GAME_CONFIG_REF, ALERTS_COLLECTION } from '@/lib/firestore';

type QuizLanguage = 'python' | 'c';

type QuestionDoc = {
  id: string;
  question: string;
  order?: number;
  marks?: number;
  python_code?: string;
  c_code?: string;
  options_python?: string[];
  options_c?: string[];
  correct_python?: string;
  correct_c?: string;
  createdAt?: unknown;
};

type GameConfig = {
  isStarted?: boolean;
  startTime?: { seconds: number; nanoseconds: number };
  duration?: number;
};

type LeaderboardEntry = { id: string; email: string; score: number };
type AlertEntry = { id: string; email: string; uid: string; type: string; timestamp?: unknown };
type ProgressEntry = {
  id: string;
  email: string;
  score: number;
  language?: QuizLanguage;
  answers?: Record<string, { selected: string; language: QuizLanguage }>;
  currentQuestionIndex?: number;
};

export default function AdminPage() {
  const { user, role, loading: authLoading, logout } = useAuth();
  const router = useRouter();
  const [questions, setQuestions] = useState<QuestionDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [newQuestion, setNewQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [gameConfig, setGameConfig] = useState<GameConfig | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [startQuizLoading, setStartQuizLoading] = useState(false);
  const [stopQuizLoading, setStopQuizLoading] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const [participantCount, setParticipantCount] = useState(0);
  const [progressEntries, setProgressEntries] = useState<ProgressEntry[]>([]);
  const [progressLoading, setProgressLoading] = useState(true);

  const [newMarks, setNewMarks] = useState('1');
  const [newPythonCode, setNewPythonCode] = useState('');
  const [newOptionsPythonRaw, setNewOptionsPythonRaw] = useState('');
  const [newCorrectPython, setNewCorrectPython] = useState('');
  const [newCCode, setNewCCode] = useState('');
  const [newOptionsCRaw, setNewOptionsCRaw] = useState('');
  const [newCorrectC, setNewCorrectC] = useState('');

  const isAdmin = role === 'admin';

  const parseOptions = (raw: string): string[] => {
    // Split strictly by newline (textarea is multiline). Handle Windows \r\n too.
    return raw
      .split(/\r?\n/g)
      .map((opt) => opt.trim())
      .filter((opt) => opt.length > 0);
  };

  const isValidQuestionForDisplay = (data: Record<string, unknown>): boolean => {
    const hasStr = (k: string) => typeof data[k] === 'string' && (data[k] as string).trim().length > 0;
    const isStringArray = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

    if (!hasStr('question')) return false;
    if (!hasStr('python_code')) return false;
    if (!hasStr('c_code')) return false;
    if (!isStringArray(data.options_python)) return false;
    if (!isStringArray(data.options_c)) return false;
    if (!hasStr('correct_python')) return false;
    if (!hasStr('correct_c')) return false;
    if (typeof data.order !== 'number' || !Number.isFinite(data.order)) return false;
    if (typeof data.marks !== 'number' || !Number.isFinite(data.marks) || data.marks <= 0) return false;

    const optionsPython = data.options_python as string[];
    const optionsC = data.options_c as string[];
    const correctPython = (data.correct_python as string).trim();
    const correctC = (data.correct_c as string).trim();
    if (optionsPython.length < 2 || optionsC.length < 2) return false;
    if (!optionsPython.includes(correctPython)) return false;
    if (!optionsC.includes(correctC)) return false;

    return true;
  };

  const normalizeQuestionOrders = useCallback(async () => {
    // Ensures orders are always unique and sequential (1..n).
    const snap = await getDocs(collection(db, 'questions'));
    const items = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const order = typeof data.order === 'number' && Number.isFinite(data.order) ? (data.order as number) : null;
      const createdAt = data.createdAt as { seconds?: number } | undefined;
      const createdAtSeconds = typeof createdAt?.seconds === 'number' ? createdAt.seconds : null;
      return { ref: d.ref, id: d.id, order, createdAtSeconds };
    });

    items.sort((a, b) => {
      const ao = a.order ?? Number.MAX_SAFE_INTEGER;
      const bo = b.order ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      const ac = a.createdAtSeconds ?? Number.MAX_SAFE_INTEGER;
      const bc = b.createdAtSeconds ?? Number.MAX_SAFE_INTEGER;
      if (ac !== bc) return ac - bc;
      return a.id.localeCompare(b.id);
    });

    const batch = writeBatch(db);
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      const desired = i + 1;
      if (items[i].order !== desired) {
        batch.update(items[i].ref, { order: desired });
        changed = true;
      }
    }
    if (changed) await batch.commit();

    // Keep an atomic counter doc in sync for future unique allocations.
    const metaRef = doc(db, 'meta', 'questions');
    await setDoc(metaRef, { maxOrder: items.length, updatedAt: serverTimestamp() }, { merge: true });
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    const unsub = onSnapshot(
      GAME_CONFIG_REF,
      (snap) => {
        if (snap.exists()) {
          setGameConfig(snap.data() as GameConfig);
        } else {
          setGameConfig({ isStarted: false, duration: 60 });
        }
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    const q = query(collection(db, 'leaderboard'), orderBy('score', 'desc'), limit(20));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLeaderboard(snap.docs.map((d) => ({
          id: d.id,
          email: d.data().email ?? '',
          score: d.data().score ?? 0,
        })));
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    // Participant count is derived from `teams` docs (one per signed-in user).
    const unsub = onSnapshot(
      collection(db, "teams"),
      (snap) => {
        setParticipantCount(snap.size);
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    const q = query(ALERTS_COLLECTION, orderBy('timestamp', 'desc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAlerts(snap.docs.map((d) => ({
          id: d.id,
          email: d.data().email ?? '',
          uid: d.data().uid ?? '',
          type: d.data().type ?? '',
          timestamp: d.data().timestamp,
        })));
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    setProgressLoading(true);
    const unsub = onSnapshot(
      collection(db, 'progress'),
      (snap) => {
        setProgressEntries(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            const email = typeof data.email === 'string' ? data.email : '';
            const score = typeof data.score === 'number' ? data.score : 0;
            const language =
              data.language === 'python' || data.language === 'c'
                ? (data.language as QuizLanguage)
                : undefined;

            const rawAnswers = data.answers;
            let answers: Record<string, { selected: string; language: QuizLanguage }> | undefined =
              undefined;
            if (rawAnswers && typeof rawAnswers === 'object') {
              const obj = rawAnswers as Record<string, unknown>;
              const next: Record<string, { selected: string; language: QuizLanguage }> = {};
              for (const [k, v] of Object.entries(obj)) {
                if (typeof v === 'string') {
                  next[k] = {
                    selected: v,
                    language: data.language === 'c' ? 'c' : 'python',
                  };
                } else if (v && typeof v === 'object') {
                  const vv = v as Record<string, unknown>;
                  const selected = typeof vv.selected === 'string' ? vv.selected : null;
                  const lang =
                    vv.language === 'c' ? 'c' : vv.language === 'python' ? 'python' : null;
                  if (selected && lang) next[k] = { selected, language: lang };
                }
              }
              answers = Object.keys(next).length > 0 ? next : undefined;
            }

            return {
              id: d.id,
              email,
              score,
              language,
              answers,
              currentQuestionIndex:
                typeof data.currentQuestionIndex === 'number' ? data.currentQuestionIndex : 0,
            };
          })
        );
        setProgressLoading(false);
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (role === 'participant') {
      router.replace('/dashboard');
    }
  }, [authLoading, user, role, router]);

  useEffect(() => {
    if (!isAdmin) return;
    setLoading(true);
    setQuestionError(null);

    const q = query(collection(db, 'questions'), orderBy('order', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next: QuestionDoc[] = [];
        for (const d of snap.docs) {
          const data = d.data() as Record<string, unknown>;
          if (!isValidQuestionForDisplay(data)) continue;
          next.push({
            id: d.id,
            question: data.question as string,
            order: data.order as number,
            marks: data.marks as number,
            python_code: data.python_code as string,
            c_code: data.c_code as string,
            options_python: data.options_python as string[],
            options_c: data.options_c as string[],
            correct_python: data.correct_python as string,
            correct_c: data.correct_c as string,
            createdAt: data.createdAt,
          });
        }
        setQuestions(next);
        setLoading(false);
      },
      (error) => {
        console.error('Questions snapshot error:', error);
        setQuestionError(error?.message ?? 'Failed to load questions.');
        setLoading(false);
      }
    );

    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (gameConfig?.duration != null) {
      setDurationMinutes(gameConfig.duration);
    }
  }, [gameConfig?.duration]);

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuestionError(null);

    const q = newQuestion.trim();
    const pythonCode = newPythonCode.trim();
    const cCode = newCCode.trim();
    const optionsPythonArray = parseOptions(newOptionsPythonRaw);
    const optionsCArray = parseOptions(newOptionsCRaw);
    const correctPython = newCorrectPython.trim();
    const correctC = newCorrectC.trim();
    const marks = Number(newMarks);

    // STRICT validation (block save + visible message)
    const fail = (msg: string) => {
      setQuestionError(msg);
      window.alert(msg);
    };
    const normalize = (str: string) => str.trim().replace(/\s+/g, ' ');

    // Debug logs (requested)
    console.log({ options_python: optionsPythonArray, correct_python: correctPython });
    console.log({ options_c: optionsCArray, correct_c: correctC });

    if (!q) return fail('Question must not be empty.');
    if (!pythonCode) return fail('python_code must not be empty.');
    if (!cCode) return fail('c_code must not be empty.');
    if (optionsPythonArray.length < 2) return fail('options_python must have at least 2 items.');
    if (optionsCArray.length < 2) return fail('options_c must have at least 2 items.');
    if (!correctPython) return fail('correct_python must not be empty.');
    if (!correctC) return fail('correct_c must not be empty.');

    // Compare with normalization (without changing stored values)
    const normalizedOptionsPython = optionsPythonArray.map(normalize);
    const normalizedCorrectPython = normalize(correctPython);
    if (!normalizedOptionsPython.includes(normalizedCorrectPython)) {
      return fail('correct_python must match one of the options.');
    }

    const normalizedOptionsC = optionsCArray.map(normalize);
    const normalizedCorrectC = normalize(correctC);
    if (!normalizedOptionsC.includes(normalizedCorrectC)) {
      return fail('correct_c must match one of the options.');
    }
    if (!Number.isFinite(marks) || marks <= 0) return fail('marks must be a number greater than 0.');

    setSubmitting(true);
    try {
      // Requirement: fetch all existing questions first, compute max(order) + 1 (fallback path).
      const existingSnap = await getDocs(collection(db, 'questions'));
      let maxExistingOrder = 0;
      for (const d of existingSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const o = typeof data.order === 'number' && Number.isFinite(data.order) ? (data.order as number) : null;
        if (o != null) maxExistingOrder = Math.max(maxExistingOrder, o);
      }

      const metaRef = doc(db, 'meta', 'questions');
      const newRef = doc(collection(db, 'questions')); // autoId

      // Atomic allocation: ensures no duplicate order even with concurrent admins.
      const allocatedOrder = await runTransaction(db, async (tx) => {
        const metaSnap = await tx.get(metaRef);
        const metaData = metaSnap.exists() ? (metaSnap.data() as Record<string, unknown>) : {};
        const metaMax =
          typeof metaData.maxOrder === 'number' && Number.isFinite(metaData.maxOrder)
            ? (metaData.maxOrder as number)
            : 0;

        const base = Math.max(metaMax, maxExistingOrder);
        const nextOrder = base > 0 ? base + 1 : 1;

        tx.set(metaRef, { maxOrder: nextOrder, updatedAt: serverTimestamp() }, { merge: true });
        tx.set(newRef, {
          question: q,
          python_code: pythonCode,
          c_code: cCode,
          options_python: optionsPythonArray,
          options_c: optionsCArray,
          correct_python: correctPython,
          correct_c: correctC,
          marks,
          order: nextOrder,
          createdAt: serverTimestamp(),
        });

        return nextOrder;
      });

      // If legacy data drift exists, normalize to keep 1..n.
      // (This is fast for typical admin sizes and keeps sequences stable.)
      await normalizeQuestionOrders();

      setNewQuestion('');
      setNewMarks('1');
      setNewPythonCode('');
      setNewOptionsPythonRaw('');
      setNewCorrectPython('');
      setNewCCode('');
      setNewOptionsCRaw('');
      setNewCorrectC('');
      setQuestionError(null);
      void allocatedOrder;
    } catch (err) {
      console.error('Add question error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to add question.';
      setQuestionError(msg);
      window.alert(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartQuiz = async () => {
    setStartQuizLoading(true);
    try {
      await setDoc(
        GAME_CONFIG_REF,
        {
          isStarted: true,
          startTime: serverTimestamp(),
          duration: durationMinutes,
        },
        { merge: true }
      );
    } finally {
      setStartQuizLoading(false);
    }
  };

  const handleStopQuiz = async () => {
    setStopQuizLoading(true);
    try {
      await setDoc(GAME_CONFIG_REF, { isStarted: false }, { merge: true });
    } finally {
      setStopQuizLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteDoc(doc(db, 'questions', id));
      await normalizeQuestionOrders();
    } catch (err) {
      console.error('Delete question error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to delete question.';
      setQuestionError(msg);
      window.alert(msg);
    } finally {
      setDeletingId(null);
    }
  };

  if (authLoading || loading) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center">
        <p className="text-sm text-zinc-400">Loading...</p>
      </main>
    );
  }

  if (!user) {
    return null;
  }

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#0b0b0f] relative">
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noiseFilter\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' /%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noiseFilter)\' /%3E%3C/svg%3E")',
        }}
      />
  
      <div
        className="relative z-10 border-b backdrop-blur-xl"
        style={{
          borderColor: "rgba(255,255,255,0.1)",
          background: "rgba(20,20,30,0.6)",
        }}
      >
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-red-400">Admin Panel</p>
            <h1 className="text-2xl font-bold text-white mt-1">Quiz Control Center</h1>
          </div>
  
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-gray-300 hover:bg-white/10"
            >
              Back
            </button>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300 hover:bg-red-500/20"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
  
      <div className="relative z-10 max-w-7xl mx-auto px-6 py-8 space-y-8">
        {/* Controls + Stats */}
        <div className="grid lg:grid-cols-2 gap-6">
          <section
            className="rounded-xl p-6 border backdrop-blur-xl"
            style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
          >
            <h2 className="text-xl font-bold text-white mb-2">Quiz Controls</h2>
            <p className="text-sm text-gray-400 mb-6">
              {gameConfig?.isStarted
                ? 'Quiz is currently live. Participants can access questions now.'
                : 'Quiz is currently stopped. Participants will see the waiting screen.'}
            </p>
  
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label htmlFor="duration" className="block text-xs text-zinc-400 mb-1">
                  Duration (minutes)
                </label>
                <input
                  id="duration"
                  type="number"
                  min={1}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) =>
                    setDurationMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))
                  }
                  className="w-28 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white focus:outline-none focus:border-red-500"
                />
              </div>
  
              <button
                type="button"
                onClick={handleStartQuiz}
                disabled={startQuizLoading || gameConfig?.isStarted}
                className="rounded-lg px-5 py-2.5 font-medium text-white disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #ff1744 0%, #c4112f 100%)' }}
              >
                {startQuizLoading
                  ? 'Starting...'
                  : gameConfig?.isStarted
                  ? 'Quiz Started'
                  : 'Start Quiz'}
              </button>
  
              {gameConfig?.isStarted && (
                <button
                  type="button"
                  onClick={handleStopQuiz}
                  disabled={stopQuizLoading}
                  className="rounded-lg border border-red-500/40 bg-red-500/10 px-5 py-2.5 font-medium text-red-300 disabled:opacity-60"
                >
                  {stopQuizLoading ? 'Stopping...' : 'Stop Quiz'}
                </button>
              )}
            </div>
          </section>
  
          <section
            className="rounded-xl p-6 border backdrop-blur-xl"
            style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
          >
            <h2 className="text-xl font-bold text-white mb-4">Live Stats</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="rounded-lg bg-black/30 border border-white/10 p-4">
                <p className="text-xs text-gray-400">Participants</p>
                <p className="text-2xl font-bold text-white mt-1">{participantCount}</p>
              </div>
              <div className="rounded-lg bg-black/30 border border-white/10 p-4">
                <p className="text-xs text-gray-400">Questions</p>
                <p className="text-2xl font-bold text-white mt-1">{questions.length}</p>
              </div>
              <div className="rounded-lg bg-black/30 border border-white/10 p-4">
                <p className="text-xs text-gray-400">Alerts</p>
                <p className="text-2xl font-bold text-red-400 mt-1">{alerts.length}</p>
              </div>
              <div className="rounded-lg bg-black/30 border border-white/10 p-4">
                <p className="text-xs text-gray-400">Status</p>
                <p className="text-lg font-bold mt-1 text-white">
                  {gameConfig?.isStarted ? 'Live' : 'Stopped'}
                </p>
              </div>
            </div>
          </section>
        </div>
  
        {/* Attempts + Leaderboard */}
        <div className="grid lg:grid-cols-2 gap-6">
          <section
            className="rounded-xl p-6 border backdrop-blur-xl"
            style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-white">Participant Answers</h2>
              <span className="text-xs text-gray-500">Live response view</span>
            </div>
  
            <div className="mt-4">
              {progressLoading ? (
                <p className="text-sm text-zinc-500">Loading participant attempts...</p>
              ) : progressEntries.length === 0 ? (
                <p className="text-sm text-zinc-500">No participant attempts yet.</p>
              ) : questions.length === 0 ? (
                <p className="text-sm text-zinc-500">No questions configured yet.</p>
              ) : (
                <ul className="max-h-96 space-y-3 overflow-y-auto">
                  {progressEntries
                    .slice()
                    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
                    .map((entry) => (
                      <li key={entry.id} className="rounded-lg border border-white/10 bg-black/30 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {entry.email || entry.id}
                            </p>
                            <p className="text-xs text-zinc-400">
                              {entry.answers ? 'Per-question language tracked' : 'No answers'}
                            </p>
                          </div>
                          <p className="text-red-400 font-semibold text-sm">{entry.score} pts</p>
                        </div>
  
                        <details className="mt-3">
                          <summary className="cursor-pointer text-xs text-red-300 hover:text-red-200">
                            View answers
                          </summary>
                          <div className="mt-3 space-y-2">
                            {questions.map((q) => {
                              const ans = entry.answers?.[q.id];
                              const selected = ans?.selected ?? '—';
                              const language = ans?.language ?? entry.language;
                              const correct =
                                language === 'python'
                                  ? q.correct_python ?? '—'
                                  : language === 'c'
                                  ? q.correct_c ?? '—'
                                  : `${q.correct_python ?? '—'} / ${q.correct_c ?? '—'}`;
  
                              return (
                                <div
                                  key={q.id}
                                  className="rounded border border-white/10 bg-zinc-950/50 px-3 py-2"
                                >
                                  <p className="text-xs text-zinc-300 truncate">{q.question}</p>
                                  <div className="mt-1 flex items-start justify-between gap-3">
                                    <p className="text-xs text-white break-words">
                                      Selected: <span className="text-zinc-300">{selected}</span>
                                    </p>
                                    <p className="text-xs text-red-400 break-words">
                                      Correct: <span className="text-red-300">{correct}</span>
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </details>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </section>
  
          <div className="space-y-6">
            <section
              className="rounded-xl p-6 border backdrop-blur-xl"
              style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Leaderboard</h2>
                <Link href="/leaderboard" className="text-sm text-red-400 hover:text-red-300">
                  View full →
                </Link>
              </div>
  
              {leaderboard.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-500">No scores yet.</p>
              ) : (
                <ul className="mt-4 max-h-56 space-y-2 overflow-y-auto">
                  {leaderboard.slice(0, 10).map((entry, idx) => (
                    <li
                      key={entry.id}
                      className="flex justify-between rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm"
                    >
                      <span className="text-zinc-300">
                        #{idx + 1} {entry.email}
                      </span>
                      <span className="text-red-400 font-medium">{entry.score} pts</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
  
            <section
              className="rounded-xl p-6 border backdrop-blur-xl"
              style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
            >
              <h2 className="text-xl font-bold text-white">Cheating Alerts</h2>
              {alerts.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-500">No alerts.</p>
              ) : (
                <ul className="mt-4 max-h-56 space-y-2 overflow-y-auto">
                  {alerts.slice(0, 15).map((a) => (
                    <li
                      key={a.id}
                      className="flex flex-wrap justify-between gap-2 rounded border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs"
                    >
                      <span className="text-red-300">{a.email}</span>
                      <span className="text-zinc-400">{a.type}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
  
        {/* Add Question */}
        <section
          className="rounded-xl p-6 border backdrop-blur-xl"
          style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
        >
          <h2 className="text-xl font-bold text-white mb-4">Add New Question</h2>

          {questionError && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {questionError}
            </div>
          )}
  
          <form onSubmit={handleAddQuestion} className="space-y-4">
            <input
              type="text"
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="Question"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
              required
            />

            <div>
              <label htmlFor="marks" className="block text-xs text-zinc-400 mb-1">
                Marks (points if correct)
              </label>
              <input
                id="marks"
                type="number"
                min={1}
                step="any"
                value={newMarks}
                onChange={(e) => setNewMarks(e.target.value)}
                className="w-40 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white focus:outline-none focus:border-red-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-white/10 bg-black/30 p-4">
                <p className="text-xs font-medium tracking-[0.25em] text-red-400 uppercase">Python</p>
                <textarea
                  value={newPythonCode}
                  onChange={(e) => setNewPythonCode(e.target.value)}
                  placeholder="Python code"
                  className="mt-3 w-full min-h-[110px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
                <textarea
                  value={newOptionsPythonRaw}
                  onChange={(e) => setNewOptionsPythonRaw(e.target.value)}
                  placeholder="Python options (comma or newline separated)"
                  className="mt-3 w-full min-h-[90px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
                <input
                  type="text"
                  value={newCorrectPython}
                  onChange={(e) => setNewCorrectPython(e.target.value)}
                  placeholder="Correct Python option (exact text)"
                  className="mt-3 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
              </div>
  
              <div className="rounded-lg border border-white/10 bg-black/30 p-4">
                <p className="text-xs font-medium tracking-[0.25em] text-red-400 uppercase">C</p>
                <textarea
                  value={newCCode}
                  onChange={(e) => setNewCCode(e.target.value)}
                  placeholder="C code"
                  className="mt-3 w-full min-h-[110px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
                <textarea
                  value={newOptionsCRaw}
                  onChange={(e) => setNewOptionsCRaw(e.target.value)}
                  placeholder="C options (comma or newline separated)"
                  className="mt-3 w-full min-h-[90px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
                <input
                  type="text"
                  value={newCorrectC}
                  onChange={(e) => setNewCorrectC(e.target.value)}
                  placeholder="Correct C option (exact text)"
                  className="mt-3 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  required
                />
              </div>
            </div>
  
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg px-5 py-3 font-medium text-white disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg, #ff1744 0%, #c4112f 100%)' }}
            >
              {submitting ? 'Adding...' : 'Add Question'}
            </button>
          </form>
        </section>
  
        {/* All Questions */}
        <section
          className="rounded-xl p-6 border backdrop-blur-xl"
          style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-white">All Questions ({questions.length})</h2>
          </div>

          {questions.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-500">
              No questions yet. Add your first question using the form above.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {questions.map((q, idx) => (
                <li
                  key={q.id}
                  className="flex items-start justify-between gap-4 rounded-lg border border-white/10 bg-black/30 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-red-400/80">
                      Question #{q.order ?? idx + 1} • Marks: {q.marks ?? '—'}
                    </p>
                    <p className="mt-1 text-sm text-white">{q.question}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(q.id)}
                    disabled={deletingId === q.id}
                    className="shrink-0 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    {deletingId === q.id ? 'Deleting...' : 'Delete'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}