'use client';

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { motion } from "framer-motion";
import { LogOut, Trophy, Brain, Settings } from "lucide-react";

export default function DashboardPage() {
  const { user, role, loading, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || (!user && typeof window !== "undefined")) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black">
        <p className="text-sm text-zinc-400">Verifying your access...</p>
      </main>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#0b0b0f]">

      {/* Noise overlay */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noiseFilter\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' /%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noiseFilter)\' /%3E%3C/svg%3E")'
        }}
      />

      {/* NAVBAR */}
      <nav className="relative z-10 border-b backdrop-blur-xl"
        style={{ borderColor: 'rgba(255,255,255,0.1)', background: 'rgba(20,20,30,0.6)' }}
      >
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-wider text-red-500">
            Laugh • Logic • Loot
          </h2>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-white text-sm font-medium">
                {user.email ?? "User"}
              </p>
              <p className="text-xs text-zinc-400">
                {role === "admin" ? "Admin Access" : "Participant"}
              </p>
            </div>

            <button
              onClick={logout}
              className="p-2 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </nav>

      {/* CONTENT */}
      <div className="relative z-10 max-w-7xl mx-auto px-6 py-8">

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8"
        >
          <h1 className="text-2xl font-semibold text-white">
            Welcome,{" "}
            <span className="text-red-400">
              {user.email ?? "Player"}
            </span>
          </h1>
        </motion.div>

        <div className="grid md:grid-cols-2 gap-6">

          {/* PARTICIPANT UI */}
          {role !== "admin" && (
            <>
              {/* QUIZ */}
              <motion.div
                onClick={() => router.push("/quiz")}
                className="rounded-xl p-8 border backdrop-blur-xl cursor-pointer group"
                style={{
                  background: 'linear-gradient(135deg, rgba(255,23,68,0.2), rgba(20,20,30,0.6))',
                  borderColor: '#ff1744',
                }}
                whileHover={{ scale: 1.02 }}
              >
                <Brain className="w-8 h-8 text-red-400 mb-4" />
                <h3 className="text-xl font-bold text-white mb-2">
                  Start Quiz
                </h3>
                <p className="text-gray-400 text-sm">
                  Test your coding knowledge
                </p>
              </motion.div>

              {/* LEADERBOARD */}
              <motion.div
                onClick={() => router.push("/leaderboard")}
                className="rounded-xl p-8 border backdrop-blur-xl cursor-pointer group"
                style={{
                  background: 'rgba(20,20,30,0.6)',
                  borderColor: 'rgba(255,255,255,0.1)',
                }}
                whileHover={{ scale: 1.02 }}
              >
                <Trophy className="w-8 h-8 text-red-400 mb-4" />
                <h3 className="text-xl font-bold text-white mb-2">
                  Leaderboard
                </h3>
                <p className="text-gray-400 text-sm">
                  Check your ranking
                </p>
              </motion.div>
            </>
          )}

          {/* ADMIN UI */}
          {role === "admin" && (
            <>
              <motion.div
                onClick={() => router.push("/admin")}
                className="rounded-xl p-8 border backdrop-blur-xl cursor-pointer group"
                style={{
                  background: 'linear-gradient(135deg, rgba(255,23,68,0.2), rgba(20,20,30,0.6))',
                  borderColor: '#ff1744',
                }}
                whileHover={{ scale: 1.02 }}
              >
                <Settings className="w-8 h-8 text-red-400 mb-4" />
                <h3 className="text-xl font-bold text-white mb-2">
                  Admin Panel
                </h3>
                <p className="text-gray-400 text-sm">
                  Manage questions & system
                </p>
              </motion.div>

              <motion.div
                onClick={() => router.push("/leaderboard")}
                className="rounded-xl p-8 border backdrop-blur-xl cursor-pointer group"
                style={{
                  background: 'rgba(20,20,30,0.6)',
                  borderColor: 'rgba(255,255,255,0.1)',
                }}
                whileHover={{ scale: 1.02 }}
              >
                <Trophy className="w-8 h-8 text-red-400 mb-4" />
                <h3 className="text-xl font-bold text-white mb-2">
                  Leaderboard
                </h3>
                <p className="text-gray-400 text-sm">
                  View rankings
                </p>
              </motion.div>
            </>
          )}

        </div>
      </div>
    </div>
  );
}