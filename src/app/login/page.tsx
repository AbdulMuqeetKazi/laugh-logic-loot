'use client';

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { motion } from "framer-motion";
import { Chrome } from "lucide-react";

export default function LoginPage() {
  const { user, loading, loginWithGoogle } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.replace("/dashboard");
    }
  }, [loading, user, router]);

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#0b0b0f]">
      
      {/* Animated gradient background */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0b0b0f] via-[#1a0a0f] to-[#0b0b0f] animate-pulse" style={{ animationDuration: '8s' }} />
      
      {/* Noise overlay */}
      <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noiseFilter\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' /%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noiseFilter)\' /%3E%3C/svg%3E")' }} />

      {/* Red glow orbs */}
      <motion.div
        className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full blur-[120px] opacity-20"
        style={{ background: '#ff1744' }}
        animate={{ scale: [1, 1.2, 1], opacity: [0.2, 0.3, 0.2] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute bottom-1/4 right-1/4 w-96 h-96 rounded-full blur-[120px] opacity-20"
        style={{ background: '#ff1744' }}
        animate={{ scale: [1.2, 1, 1.2], opacity: [0.3, 0.2, 0.3] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Content */}
      <div className="relative z-10 min-h-screen flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="w-full max-w-md"
        >
          {/* Glass card */}
          <div
            className="rounded-2xl p-8 backdrop-blur-xl border shadow-2xl"
            style={{
              background: 'rgba(20, 20, 30, 0.6)',
              borderColor: 'rgba(255, 255, 255, 0.1)',
              boxShadow: '0 0 40px rgba(255, 23, 68, 0.1)',
            }}
          >
            {/* Title */}
            <div className="text-center mb-8">
              <motion.h1
                className="text-4xl font-bold mb-2 tracking-wider"
                style={{
                  fontFamily: 'Orbitron, sans-serif',
                  background: 'linear-gradient(to right, #ffffff, #ff1744)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.2 }}
              >
                Laugh • Logic • Loot
              </motion.h1>

              <motion.p
                className="text-gray-400 text-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
              >
                Sign in to join the quiz and view your dashboard.
              </motion.p>
            </div>

            {/* LOGIN BUTTON */}
            <motion.button
              onClick={loginWithGoogle}
              disabled={loading}
              className="w-full py-3 px-6 rounded-lg font-medium flex items-center justify-center gap-3 relative overflow-hidden"
              style={{
                background: 'linear-gradient(135deg, #ff1744 0%, #c4112f 100%)',
                color: '#ffffff',
              }}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="absolute inset-0 bg-white opacity-0 hover:opacity-10 transition-opacity" />
              <Chrome className="w-5 h-5" />
              <span>
                {loading ? "Connecting..." : "Sign in with Google"}
              </span>
            </motion.button>

            {/* Footer */}
            <motion.div
              className="text-center text-xs text-gray-500 pt-6"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6 }}
            >
              Authorized Access Only
            </motion.div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}