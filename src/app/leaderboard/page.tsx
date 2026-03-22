'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';

type LeaderboardEntry = {
  id: string;
  email: string;
  score: number;
  lastUpdated?: unknown;
};

export default function LeaderboardPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    const q = query(
      collection(db, 'leaderboard'),
      orderBy('score', 'desc'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: LeaderboardEntry[] = snap.docs.map((d) => ({
          id: d.id,
          email: d.data().email ?? '',
          score: d.data().score ?? 0,
          lastUpdated: d.data().lastUpdated,
        }));
        setEntries(list);
        setLoading(false);
      },
      (error) => console.error("Snapshot error:", error)
    );
    return () => unsub();
  }, []);

  if (authLoading || loading) {
    return (
      <main className="min-h-screen heist-gradient flex items-center justify-center">
        <p className="text-sm text-zinc-400">Loading leaderboard...</p>
      </main>
    );
  }

  if (!user) {
    return null;
  }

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
          <h1 className="text-xl font-bold text-white">Leaderboard</h1>
  
          <button
            onClick={() => router.push('/dashboard')}
            className="text-gray-400 hover:text-white text-sm"
          >
            Dashboard
          </button>
        </div>
      </div>
  
      {/* MAIN */}
      <div className="relative z-10 max-w-4xl mx-auto px-6 py-8">
  
        {/* HEADER */}
        <div className="text-center mb-10">
          <h2 className="text-4xl font-bold text-white mb-2">
            Top Performers
          </h2>
          <p className="text-gray-400 text-sm">
            Live rankings based on score
          </p>
        </div>
  
        {entries.length === 0 ? (
          <p className="text-center text-zinc-500 py-10">
            No scores yet.
          </p>
        ) : (
          <div className="space-y-4">
  
            {/* TOP 3 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
              {entries.slice(0, 3).map((entry, idx) => (
                <div
                  key={entry.id}
                  className="rounded-xl p-6 text-center border backdrop-blur-xl"
                  style={{
                    background: 'rgba(20,20,30,0.6)',
                    borderColor:
                      idx === 0
                        ? '#ffd700'
                        : idx === 1
                        ? '#c0c0c0'
                        : '#cd7f32',
                  }}
                >
                  <p className="text-sm text-gray-400">Rank</p>
                  <p className="text-3xl font-bold text-white">
                    #{idx + 1}
                  </p>
  
                  <p className="mt-2 text-white text-sm truncate">
                    {entry.email}
                  </p>
  
                  <p className="mt-2 text-xl font-bold text-red-400">
                    {entry.score}
                  </p>
                </div>
              ))}
            </div>
  
            {/* REST */}
            <div className="space-y-3">
              {entries.slice(3).map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-4 py-3"
                >
                  <div className="flex items-center gap-4">
                    <span className="text-gray-400 w-6 text-center">
                      #{idx + 4}
                    </span>
                    <span className="text-white text-sm truncate max-w-[220px]">
                      {entry.email}
                    </span>
                  </div>
  
                  <span className="text-red-400 font-semibold">
                    {entry.score} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}