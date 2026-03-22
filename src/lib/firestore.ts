import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { db } from './firebase';

export const GAME_CONFIG_REF = doc(db, 'game', 'config');

export const DEFAULT_GAME_CONFIG = {
  isStarted: false,
  // Stored as a Firestore Timestamp on quiz start (serverTimestamp()).
  startTime: null as unknown,
  // Duration is in minutes.
  duration: 60,
};

export async function ensureGameConfigExists() {
  try {
    const snap = await getDoc(GAME_CONFIG_REF);
    if (!snap.exists()) {
      await setDoc(GAME_CONFIG_REF, DEFAULT_GAME_CONFIG, { merge: false });
    }
  } catch {
    // Safety: never crash the app if Firestore is unreachable or security rules block writes.
  }
}

export async function ensureTeamDoc(uid: string, email: string | null | undefined) {
  if (!uid || !email) return;
  try {
    const teamRef = doc(db, "teams", uid);
    await setDoc(
      teamRef,
      { email: email.trim(), createdAt: serverTimestamp() },
      { merge: true }
    );
  } catch {
    // Safety: team docs are convenience for participant counting.
  }
}

export function progressRef(uid: string) {
  return doc(db, 'progress', uid);
}

export function leaderboardRef(uid: string) {
  return doc(db, 'leaderboard', uid);
}

export const ALERTS_COLLECTION = collection(db, 'alerts');
