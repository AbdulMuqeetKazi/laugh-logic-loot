'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { getDoc, setDoc, getDocs, collection, query, orderBy, serverTimestamp, onSnapshot } from 'firebase/firestore';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { GAME_CONFIG_REF, progressRef, leaderboardRef } from '@/lib/firestore';
import { useAntiCheat } from '@/hooks/useAntiCheat';

type QuizLanguage = 'python' | 'c';

type Question = {
  id: string;
  order: number;
  question: string;
  python_code: string;
  c_code: string;
  options_python: string[];
  options_c: string[];
  correct_python: string;
  correct_c: string;
  marks: number;
};

const TIMER_SECONDS = 1800;

function parseQuestionDoc(d: QueryDocumentSnapshot): Question | null {
  const data = d.data() as Record<string, unknown>;
  const order = typeof data.order === 'number' ? data.order : null;
  const marks =
    typeof data.marks === 'number' &&
    Number.isFinite(data.marks) &&
    Number.isInteger(data.marks) &&
    data.marks >= 0
      ? data.marks
      : null;
  const question = typeof data.question === 'string' ? data.question.trim() : '';
  const python_code = typeof data.python_code === 'string' ? data.python_code : '';
  const c_code = typeof data.c_code === 'string' ? data.c_code : '';
  const options_python =
    Array.isArray(data.options_python) && data.options_python.every((v) => typeof v === 'string')
      ? (data.options_python as string[])
      : null;
  const options_c =
    Array.isArray(data.options_c) && data.options_c.every((v) => typeof v === 'string')
      ? (data.options_c as string[])
      : null;
  const correct_python = typeof data.correct_python === 'string' ? data.correct_python : '';
  const correct_c = typeof data.correct_c === 'string' ? data.correct_c : '';

  if (
    order === null ||
    marks === null ||
    !question ||
    !options_python ||
    !options_c ||
    options_python.length < 2 ||
    options_c.length < 2 ||
    !correct_python ||
    !correct_c
  ) {
    return null;
  }

  return {
    id: d.id,
    order,
    marks,
    question,
    python_code,
    c_code,
    options_python,
    options_c,
    correct_python,
    correct_c,
  };
}

type ProgressData = {
  email: string;
  currentQuestionIndex: number;
  score: number;
  lastUpdated: unknown;
  // Legacy field: older versions stored a quiz-wide language here.
  language?: QuizLanguage | null;
  answers?: Record<string, { selected: string; language: QuizLanguage }>;
};

type GameConfig = {
  isStarted?: boolean;
  startTime?: { seconds: number; toMillis?: () => number };
  duration?: number;
};

function normalizeAnswer(s: string): string {
  return s.trim().toLowerCase();
}

function getStartTimeMs(startTime: GameConfig['startTime']): number | null {
  if (!startTime) return null;
  const t = startTime as { seconds?: number; toMillis?: () => number };
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t.seconds === 'number') return t.seconds * 1000;
  return null;
}

export default function QuizPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [gameConfig, setGameConfig] = useState<GameConfig | null>(null);
  const [gameConfigLoading, setGameConfigLoading] = useState(true);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [progressLoading, setProgressLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeLanguageTab, setActiveLanguageTab] = useState<QuizLanguage>('python');
  const [answersByQid, setAnswersByQid] = useState<
    Record<string, { selected: string; language: QuizLanguage }>
  >({});
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(TIMER_SECONDS);
  const [isFinished, setIsFinished] = useState(false);
  const [globalTimeRemaining, setGlobalTimeRemaining] = useState<number | null>(null);
  const [isQuizTimeOver, setIsQuizTimeOver] = useState(false);
  const [isDisqualified, setIsDisqualified] = useState(false);
  const [isSelectingOption, setIsSelectingOption] = useState(false);
  const questionTimeoutHandledRef = useRef(false);

  const quizReady = gameConfig?.isStarted && !questionsLoading && !progressLoading;

  const { warningCount } = useAntiCheat({
    enabled: !!user && !!gameConfig?.isStarted && !isFinished && !isQuizTimeOver && !isDisqualified,
    userId: user?.uid,
    userEmail: user?.email,
    onDisqualified: () => setIsDisqualified(true),
    maxWarnings: 2,
  });

  useEffect(() => {
    const unsub = onSnapshot(
      GAME_CONFIG_REF,
      (snap) => {
        if (snap.exists()) {
          setGameConfig(snap.data() as GameConfig);
        } else {
          setGameConfig({ isStarted: false, duration: 60 });
        }
        setGameConfigLoading(false);
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'questions'),
      orderBy('order', 'asc')
    );
    getDocs(q)
      .then((snap) => {
        const list: Question[] = snap.docs
          .map((d) => parseQuestionDoc(d))
          .filter((q): q is Question => q != null);
        const ordered = list.slice().sort((a, b) => a.order - b.order);
        setQuestions(ordered);
      })
      .finally(() => setQuestionsLoading(false));
  }, []);

  const currentQuestion = questions[currentIndex];
  const isLastQuestion = questions.length > 0 && currentIndex === questions.length - 1;
  const currentAnswer = currentQuestion ? answersByQid[currentQuestion.id] : undefined;

  useEffect(() => {
    questionTimeoutHandledRef.current = false;
  }, [currentQuestion?.id]);

  useEffect(() => {
    if (!currentQuestion) return;
    if (currentAnswer?.language) {
      setActiveLanguageTab(currentAnswer.language);
      return;
    }
    // Default tab for unanswered questions.
    setActiveLanguageTab('python');
  }, [currentQuestion?.id, currentAnswer?.language]);

  useEffect(() => {
    if (!gameConfig?.isStarted || !gameConfig?.startTime || gameConfig?.duration == null) {
      setGlobalTimeRemaining(null);
      return;
    }
    const startMs = getStartTimeMs(gameConfig.startTime);
    if (startMs == null) return;
    const endMs = startMs + gameConfig.duration * 60 * 1000;
    const update = () => {
      const remaining = Math.max(0, Math.floor((endMs - Date.now()) / 1000));
      setGlobalTimeRemaining(remaining);
      if (remaining <= 0) setIsQuizTimeOver(true);
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [gameConfig?.isStarted, gameConfig?.startTime, gameConfig?.duration]);

  useEffect(() => {
    if (authLoading || !user || questionsLoading || !gameConfig?.isStarted) return;
    getDoc(progressRef(user.uid))
      .then(async (snap) => {
        if (!snap.exists()) {
          // Create default progress doc so refresh/resume is deterministic.
          await setDoc(
            progressRef(user.uid),
            {
              email: user.email,
              currentQuestionIndex: 0,
              score: 0,
              language: null,
              answers: {},
              lastUpdated: serverTimestamp(),
            },
            { merge: true }
          );
          // Ensure a leaderboard doc exists for this participant.
          await setDoc(
            leaderboardRef(user.uid),
            { email: user.email, score: 0, lastUpdated: serverTimestamp() },
            { merge: true }
          );
          return;
        }

        const data = snap.data() as ProgressData;
        const idx = data.currentQuestionIndex ?? 0;
        const loadedScore = data.score ?? 0;
        // Parse answers stored as:
        // progress/{uid}/answers[qId] = { selected: option, language: "python"|"c" }
        // Also support legacy answers stored as strings.
        const rawAnswers = data.answers;
        const parsedAnswers: Record<string, { selected: string; language: QuizLanguage }> = {};
        if (rawAnswers && typeof rawAnswers === 'object') {
          for (const [qid, v] of Object.entries(rawAnswers as Record<string, unknown>)) {
            if (typeof v === 'string') {
              // Legacy fallback: treat as python by default.
              parsedAnswers[qid] = { selected: v, language: data.language === 'c' ? 'c' : 'python' };
            } else if (v && typeof v === 'object') {
              const vv = v as Record<string, unknown>;
              const selected = typeof vv.selected === 'string' ? vv.selected : null;
              const language = vv.language === 'c' ? 'c' : vv.language === 'python' ? 'python' : null;
              if (selected && language) parsedAnswers[qid] = { selected, language };
            }
          }
        }

        setAnswersByQid(parsedAnswers);
        if (idx >= questions.length && questions.length > 0) {
          setCurrentIndex(questions.length - 1);
          setScore(loadedScore);
          setIsFinished(true);
        } else if (idx < questions.length) {
          setCurrentIndex(idx);
          setScore(loadedScore);
        }
        if (loadedScore > 0) {
          await setDoc(
            leaderboardRef(user.uid),
            { email: user.email, score: loadedScore, lastUpdated: serverTimestamp() },
            { merge: true }
          );
        }
      })
      .finally(() => setProgressLoading(false));
  }, [authLoading, user, questionsLoading, questions.length, gameConfig?.isStarted]);

  const saveProgress = useCallback(
    async (nextIndex: number, newScore: number) => {
      if (!user?.uid) return;
      const data = {
        email: user.email,
        currentQuestionIndex: nextIndex,
        score: newScore,
        lastUpdated: serverTimestamp(),
      };
      await setDoc(progressRef(user.uid), data, { merge: true });
      // Update leaderboard after every question (even timeouts).
      await setDoc(
        leaderboardRef(user.uid),
        { email: user.email, score: newScore, lastUpdated: serverTimestamp() },
        { merge: true }
      );
    },
    [user?.uid, user?.email]
  );

  const moveToNext = useCallback(
    (pointsToAdd = 0) => {
      const newScore = score + pointsToAdd;
      const nextIndex = isLastQuestion ? questions.length : currentIndex + 1;
      setScore(newScore);
      setTimeLeft(TIMER_SECONDS);
      if (isLastQuestion) {
        setIsFinished(true);
        void saveProgress(nextIndex, newScore);
      } else {
        setCurrentIndex(nextIndex);
        void saveProgress(nextIndex, newScore);
      }
    },
    [isLastQuestion, currentIndex, score, saveProgress, questions.length]
  );

  useEffect(() => {
    if (!user && !authLoading) {
      router.replace('/login');
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    if (isFinished || isQuizTimeOver || isDisqualified || progressLoading || questions.length === 0) return;
    if (timeLeft <= 0) {
      if (!currentAnswer && !questionTimeoutHandledRef.current) {
        questionTimeoutHandledRef.current = true;
        moveToNext(0);
      }
      return;
    }
    const t = setInterval(() => setTimeLeft((n) => n - 1), 1000);
    return () => clearInterval(t);
  }, [
    timeLeft,
    isFinished,
    isQuizTimeOver,
    isDisqualified,
    progressLoading,
    moveToNext,
    questions.length,
    currentAnswer,
    currentQuestion?.id,
  ]);

  const handleOptionSelect = async (selectedOption: string) => {
    if (!user?.uid || !currentQuestion) return;
    // Hard-lock once the quiz is over/locked.
    if (isFinished || isQuizTimeOver || isDisqualified) return;
    if (isSelectingOption) return;
    const qId = currentQuestion.id;

    // If this question was already answered (resume/refresh), do not allow changing it.
    if (answersByQid[qId]) return;

    const language = activeLanguageTab;

    setIsSelectingOption(true);
    try {
      const progressSnap = await getDoc(progressRef(user.uid));
      const rawExisting = progressSnap.exists()
        ? (progressSnap.data() as ProgressData).answers?.[qId]
        : undefined;
      if (rawExisting != null) {
        if (typeof rawExisting === 'string') {
          setAnswersByQid((prev) => ({
            ...prev,
            [qId]: { selected: rawExisting, language: 'python' },
          }));
        } else if (rawExisting && typeof rawExisting === 'object') {
          const vv = rawExisting as Record<string, unknown>;
          const sel = typeof vv.selected === 'string' ? vv.selected : null;
          const lang =
            vv.language === 'c' ? 'c' : vv.language === 'python' ? 'python' : null;
          if (sel && lang) {
            setAnswersByQid((prev) => ({ ...prev, [qId]: { selected: sel, language: lang } }));
          }
        }
        return;
      }

      // 1) Persist selected option immediately.
      await setDoc(
        progressRef(user.uid),
        {
          // progress/{uid}/answers[qId] = { selected: option, language: "python"|"c" }
          [`answers.${qId}`]: { selected: selectedOption, language },
        },
        { merge: true }
      );
      setAnswersByQid((prev) => ({
        ...prev,
        [qId]: { selected: selectedOption, language },
      }));

      // 2) Score internally (without showing correctness to the participant).
      const correct = language === 'python' ? currentQuestion.correct_python : currentQuestion.correct_c;
      const isCorrect = normalizeAnswer(selectedOption) === normalizeAnswer(correct);
      const points = isCorrect ? currentQuestion.marks : 0;

      // 3) Advance quiz.
      moveToNext(points);
    } finally {
      setIsSelectingOption(false);
    }
  };

  if (authLoading || gameConfigLoading) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center">
        <p className="text-sm text-zinc-400">Loading...</p>
      </main>
    );
  }

  if (!user) {
    return null;
  }

  if (!gameConfig?.isStarted && !isFinished && !isQuizTimeOver && !isDisqualified) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center px-4">
        <div className="heist-card w-full max-w-md p-8 text-center">
          <h1 className="text-xl font-bold text-white">Waiting for admin to start quiz</h1>
          <p className="mt-4 text-sm text-zinc-400">
            The quiz will begin once an administrator starts it.
          </p>
        </div>
      </main>
    );
  }

  if (quizReady && questions.length === 0) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center px-4">
        <div className="heist-card w-full max-w-md p-8 text-center">
          <p className="text-xs font-medium tracking-[0.25em] text-red-400 uppercase">No Questions</p>
          <h1 className="mt-4 text-xl font-bold text-white">Quiz Not Ready</h1>
          <p className="mt-2 text-sm text-zinc-400">
            No questions available. Contact admin
          </p>
        </div>
      </main>
    );
  }

  if (isDisqualified) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center px-4">
        <div className="heist-card w-full max-w-md p-8 text-center">
          <p className="text-xs font-medium tracking-[0.25em] text-red-400 uppercase">
            Disqualified
          </p>
          <h1 className="mt-4 text-xl font-bold text-white">
            You have been disqualified
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Multiple rule violations were detected. Your quiz has been locked.
          </p>
        </div>
      </main>
    );
  }

  if (isFinished || isQuizTimeOver) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center px-4">
        <div className="heist-card w-full max-w-md p-8 text-center">
          <p className="text-xs font-medium tracking-[0.25em] text-red-400 uppercase">
            {isQuizTimeOver ? 'Time up' : 'Quiz Completed'}
          </p>
          <h1 className="mt-4 text-3xl font-bold text-white">Final Score</h1>
          <p className="mt-2 text-5xl font-extrabold text-red-500">{score}</p>
          <p className="mt-4 text-sm text-zinc-400">Thanks for playing.</p>
        </div>
      </main>
    );
  }

  if (!quizReady) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center">
        <p className="text-sm text-zinc-400">Loading your progress...</p>
      </main>
    );
  }

  const formatGlobalTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  };

  return (
    <div className="min-h-screen bg-[#0b0b0f] relative">
  
      {/* Noise */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noiseFilter\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' /%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noiseFilter)\' /%3E%3C/svg%3E")',
        }}
      />
  
      {/* TOP BAR */}
      <div className="relative z-10 border-b backdrop-blur-xl"
        style={{ background: 'rgba(20,20,30,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
      >
        <div className="max-w-4xl mx-auto px-6 py-4 flex justify-between items-center">
          <span className="text-gray-400 text-sm">
            Question {currentIndex + 1} / {questions.length}
          </span>
  
          <span className={`text-xl font-bold ${timeLeft <= 10 ? 'text-red-500 animate-pulse' : 'text-white'}`}>
            {timeLeft}s
          </span>
        </div>
      </div>
  
      {/* PROGRESS BAR */}
      <div className="h-1 bg-gray-800">
        <div
          className="h-full bg-red-500 transition-all"
          style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
        />
      </div>
  
      {/* MAIN */}
      <div className="relative z-10 max-w-4xl mx-auto px-6 py-8">
  
        {/* Question */}
        <h2 className="text-2xl font-bold text-white mb-6 text-center">
          {currentQuestion.question}
        </h2>
  
        {/* Language Toggle */}
        <div className="flex justify-center mb-6 gap-2">
          <button
            disabled={!!answersByQid[currentQuestion.id]}
            onClick={() => setActiveLanguageTab('python')}
            className={`px-6 py-2 rounded-lg ${
              activeLanguageTab === 'python'
                ? 'bg-red-500 text-white'
                : 'bg-white/10 text-gray-400'
            }`}
          >
            Python
          </button>
  
          <button
            disabled={!!answersByQid[currentQuestion.id]}
            onClick={() => setActiveLanguageTab('c')}
            className={`px-6 py-2 rounded-lg ${
              activeLanguageTab === 'c'
                ? 'bg-red-500 text-white'
                : 'bg-white/10 text-gray-400'
            }`}
          >
            C
          </button>
        </div>
  
        {/* Code */}
        {(activeLanguageTab === 'python'
          ? currentQuestion.python_code
          : currentQuestion.c_code) && (
          <div className="rounded-xl p-6 mb-6 border backdrop-blur-xl"
            style={{
              background: 'rgba(10,10,15,0.8)',
              borderColor: 'rgba(255,255,255,0.1)',
            }}
          >
            <pre className="text-sm text-gray-300 whitespace-pre-wrap">
              {activeLanguageTab === 'python'
                ? currentQuestion.python_code
                : currentQuestion.c_code}
            </pre>
          </div>
        )}
  
        {/* OPTIONS */}
        <div className="space-y-3">
          {(activeLanguageTab === 'python'
            ? currentQuestion.options_python
            : currentQuestion.options_c
          ).map((opt) => {
  
            const selected = answersByQid[currentQuestion.id]?.selected === opt;
            const disabled =
              !!answersByQid[currentQuestion.id] ||
              isSelectingOption ||
              isFinished ||
              isQuizTimeOver ||
              isDisqualified;
  
            return (
              <button
                key={opt}
                onClick={() => handleOptionSelect(opt)}
                disabled={disabled}
                className={`w-full p-4 rounded-xl text-left border transition ${
                  selected
                    ? 'border-red-500 bg-red-500/20'
                    : 'border-white/10 bg-white/5 hover:border-red-500/50'
                } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <span className="text-white">{opt}</span>
              </button>
            );
          })}
        </div>
  
        {/* GLOBAL TIMER */}
        {globalTimeRemaining != null && (
          <p className="text-center text-gray-400 mt-6 text-sm">
            Ends in {formatGlobalTime(globalTimeRemaining)}
          </p>
        )}
  
        {/* WARNING */}
        {warningCount > 0 && (
          <div className="mt-4 text-center text-red-400 text-sm">
            Warning: {2 - warningCount} remaining
          </div>
        )}
      </div>
    </div>
  );
}
