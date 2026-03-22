'use client';

import { useEffect, useCallback, useState, useRef } from 'react';
import { addDoc, serverTimestamp } from 'firebase/firestore';
import { ALERTS_COLLECTION } from '@/lib/firestore';

export type CheatType = 'tab-switch' | 'fullscreen-exit' | 'copy' | 'right-click' | 'paste';

export type UseAntiCheatOptions = {
  enabled: boolean;
  userId: string | undefined;
  userEmail: string | null | undefined;
  onDisqualified: () => void;
  maxWarnings?: number;
};

export function useAntiCheat({
  enabled,
  userId,
  userEmail,
  onDisqualified,
  maxWarnings = 2,
}: UseAntiCheatOptions) {
  const [warningCount, setWarningCount] = useState(0);
  const [isDisqualified, setIsDisqualified] = useState(false);
  const prevEnabledRef = useRef(enabled);

  useEffect(() => {
    // Reset state at the start of each new enabled period (e.g. new quiz round).
    if (enabled && !prevEnabledRef.current) {
      const reset = () => {
        setWarningCount(0);
        setIsDisqualified(false);
      };
      // Avoid synchronous setState calls directly in the effect body.
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(reset);
      } else {
        setTimeout(reset, 0);
      }
    }
    prevEnabledRef.current = enabled;
  }, [enabled]);

  const logViolation = useCallback(
    async (type: CheatType) => {
      if (!userId || !userEmail || typeof window === 'undefined') return;
      try {
        await addDoc(ALERTS_COLLECTION, {
          email: userEmail,
          uid: userId,
          type,
          timestamp: serverTimestamp(),
        });
      } catch {
        // Silently fail logging
      }
    },
    [userId, userEmail]
  );

  const handleViolation = useCallback(
    (type: CheatType) => {
      if (!enabled || isDisqualified) return;
      void logViolation(type);
      setWarningCount((prev) => {
        const next = prev + 1;
        if (next >= maxWarnings) {
          setIsDisqualified(true);
          onDisqualified();
        }
        return next;
      });
    },
    [enabled, isDisqualified, maxWarnings, logViolation, onDisqualified]
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleViolation('tab-switch');
      }
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        handleViolation('fullscreen-exit');
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      handleViolation('right-click');
    };

    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      handleViolation('copy');
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      handleViolation('paste');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('paste', handlePaste);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('paste', handlePaste);
    };
  }, [enabled, handleViolation]);

  return {
    warningCount,
    isDisqualified,
    remainingWarnings: Math.max(0, maxWarnings - warningCount),
  };
}
