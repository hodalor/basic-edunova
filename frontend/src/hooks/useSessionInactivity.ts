import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

import { useAuthStore } from '../store/authStore';

const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const activityEvents: Array<keyof WindowEventMap> = [
  'mousemove',
  'mousedown',
  'pointerdown',
  'keydown',
  'touchstart',
  'scroll',
  'wheel',
  'click',
];

const useSessionInactivity = () => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const logout = useAuthStore((state) => state.logout);
  const timeoutRef = useRef<number | null>(null);
  const lastActivityRef = useRef(Date.now());

  useEffect(() => {
    if (!isAuthenticated) {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      return undefined;
    }

    const clearTimer = () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    const startTimer = () => {
      clearTimer();
      timeoutRef.current = window.setTimeout(() => {
        const idleFor = Date.now() - lastActivityRef.current;
        if (idleFor < INACTIVITY_TIMEOUT_MS - 1000) {
          startTimer();
          return;
        }
        logout();
        toast('You were logged out after 5 minutes of inactivity.');
        if (window.location.pathname !== '/login') {
          window.location.assign('/login');
        }
      }, INACTIVITY_TIMEOUT_MS);
    };

    const handleActivity = () => {
      lastActivityRef.current = Date.now();
      startTimer();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleActivity();
      }
    };

    lastActivityRef.current = Date.now();
    startTimer();
    activityEvents.forEach((eventName) =>
      window.addEventListener(eventName, handleActivity, { passive: true })
    );
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearTimer();
      activityEvents.forEach((eventName) =>
        window.removeEventListener(eventName, handleActivity)
      );
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAuthenticated, logout]);
};

export default useSessionInactivity;
