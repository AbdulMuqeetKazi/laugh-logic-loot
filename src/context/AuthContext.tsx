'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { auth } from "@/lib/firebase";
import {
  ADMIN_LOGIN_TIME_KEY,
  ADMIN_SESSION_TIMEOUT_MS,
  getRoleForEmail,
  type UserRole,
} from "@/lib/constants";
import { ensureGameConfigExists, ensureTeamDoc } from "@/lib/firestore";

type AuthContextValue = {
  user: User | null;
  role: UserRole | null;
  loading: boolean;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const role = useMemo<UserRole | null>(
    () => (user ? getRoleForEmail(user.email) : null),
    [user]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    // Ensure required Firestore defaults exist.
    void ensureGameConfigExists();
  }, []);

  useEffect(() => {
    // Ensure user team profile doc exists for participant counting.
    if (!user?.uid || !user?.email) return;
    void ensureTeamDoc(user.uid, user.email);
  }, [user?.uid, user?.email]);

  useEffect(() => {
    if (!user || role !== "admin" || typeof window === "undefined") return;
    const stored = localStorage.getItem(ADMIN_LOGIN_TIME_KEY);
    const loginTime = stored ? parseInt(stored, 10) : 0;
    const now = Date.now();
    if (loginTime && now - loginTime > ADMIN_SESSION_TIMEOUT_MS) {
      signOut(auth).then(() => {
        localStorage.removeItem(ADMIN_LOGIN_TIME_KEY);
        router.replace("/login");
      });
    }
  }, [user, role, router]);

  const loginWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    setLoading(true);
    try {
      const result = await signInWithPopup(auth, provider);
      const signedInUser = result.user;

      if (signedInUser?.email) {
        await ensureTeamDoc(signedInUser.uid, signedInUser.email);

        if (getRoleForEmail(signedInUser.email) === "admin") {
          if (typeof window !== "undefined") {
            localStorage.setItem(ADMIN_LOGIN_TIME_KEY, String(Date.now()));
          }
        }
      }

      router.replace("/dashboard");
    } catch (error) {
      setLoading(false);
    }
  };

  const logout = async () => {
    setLoading(true);
    try {
      await signOut(auth);
      if (typeof window !== "undefined") {
        localStorage.removeItem(ADMIN_LOGIN_TIME_KEY);
      }
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  };

  const value = useMemo(
    () => ({
      user,
      role,
      loading,
      loginWithGoogle,
      logout,
    }),
    [user, role, loading]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}

