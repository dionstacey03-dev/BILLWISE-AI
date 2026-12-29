import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { syncUserProfileToFirestore } from '../services/firestoreRepository';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  sessionExpired: boolean;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  markSessionExpired: () => void;
  clearSessionExpired: () => void;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    void setPersistence(auth, browserLocalPersistence).catch(() => {
      // Fallback to Firebase default persistence if storage is restricted
    });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setSessionExpired(false);
        try {
          await syncUserProfileToFirestore(nextUser);
        } catch (err) {
          console.error('Failed to sync user profile:', err instanceof Error ? err.message : String(err));
        }
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    setSessionExpired(false);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        await syncUserProfileToFirestore(result.user);
      }
      return result.user;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Your browser blocked the sign-in window. Please allow popups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('This domain is not authorized for sign-in yet. Contact your workspace administrator.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Unable to reach authentication service. Check your internet connection and retry.');
      } else {
        setAuthError('Google sign-in could not be completed. Please try again.');
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setSessionExpired(false);
    await signOut(auth);
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) {
      setSessionExpired(true);
      return false;
    }
    try {
      await current.getIdToken(true);
      setSessionExpired(false);
      return true;
    } catch {
      setSessionExpired(true);
      return false;
    }
  }, []);

  const markSessionExpired = useCallback(() => {
    setSessionExpired(true);
  }, []);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        authError,
        sessionExpired,
        signInWithGoogle,
        signOutUser,
        refreshSession,
        markSessionExpired,
        clearSessionExpired,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
