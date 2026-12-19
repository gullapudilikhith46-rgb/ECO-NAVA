import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';
import { econovaApi } from '../services/api.ts';
import { syncFirebaseUserProfile } from '../services/firestoreSync.ts';
import type { AuthUser, AuthView, NavTab, UserRole, VoiceLanguage } from '../types/econova.ts';

interface AuthContextValue {
  user: AuthUser | null;
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  isAuthenticated: boolean;
  isLoadingAuth: boolean;
  hasRegisteredUsers: boolean;
  authView: AuthView | null;
  intendedTab: NavTab | null;
  authNotice: string | null;
  setIntendedTab: (tab: NavTab | null) => void;
  openAuthView: (view: AuthView, nextIntendedTab?: NavTab | null) => void;
  closeAuthView: () => void;
  clearAuthNotice: () => void;
  login: (payload: { email: string; password: string; rememberMe: boolean }) => Promise<AuthUser>;
  register: (payload: {
    fullName: string;
    email: string;
    organization?: string;
    role: UserRole;
    preferredLanguage?: VoiceLanguage;
    password: string;
    confirmPassword: string;
  }) => Promise<AuthUser>;
  signInWithGoogle: (requestedRole?: UserRole) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_DISPLAY_NAMES: Record<UserRole, string> = {
  donor: 'Donor (Food Business)',
  receiver: 'NGO / Volunteer Receiver',
  'biogas-operator': 'Biogas Operator',
  admin: 'Admin',
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [hasRegisteredUsers, setHasRegisteredUsers] = useState<boolean>(true);
  const [authView, setAuthView] = useState<AuthView | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = window.location.pathname;
    if (p === '/login') return 'login';
    if (p === '/register') return 'register';
    if (p === '/forgot-password') return 'forgot-password';
    if (p === '/reset-password') return 'reset-password';
    return null;
  });
  const [intendedTab, setIntendedTab] = useState<NavTab | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const syncAuthPath = useCallback((view: AuthView | null) => {
    if (typeof window === 'undefined') return;
    if (view) {
      const target =
        view === 'login'
          ? '/login'
          : view === 'register'
          ? '/register'
          : view === 'forgot-password'
          ? '/forgot-password'
          : `/reset-password${window.location.search}`;
      if (window.location.pathname !== target.split('?')[0]) {
        window.history.pushState({}, '', target);
      }
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setIsLoadingAuth(true);
    try {
      const [boot, meResult] = await Promise.allSettled([
        econovaApi.auth.bootstrapStatus(),
        econovaApi.auth.me(),
      ]);
      if (boot.status === 'fulfilled') {
        setHasRegisteredUsers(boot.value.hasUsers);
      }
      if (meResult.status === 'fulfilled') {
        setUser(meResult.value.user);
      } else if (auth.currentUser && auth.currentUser.emailVerified) {
        try {
          const idToken = await auth.currentUser.getIdToken();
          const { user: fbLinkedUser } = await econovaApi.auth.firebaseSession(idToken);
          setUser(fbLinkedUser);
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser && fbUser.emailVerified) {
        try {
          await syncFirebaseUserProfile(fbUser);
        } catch {
          // Non-fatal if offline; Firestore offline persistence/error boundary handles explicit failures
        }
      }
      setAuthReady(true);
      await refreshSession();
    });
    return () => unsub();
  }, [refreshSession]);

  useEffect(() => {
    const handleSessionExpired = (event: Event) => {
      const custom = event as CustomEvent<string>;
      setUser(null);
      setAuthNotice(custom.detail || 'Your session expired. Please sign in again.');
      setAuthView('login');
      syncAuthPath('login');
    };
    window.addEventListener('econova-session-expired', handleSessionExpired);
    return () => window.removeEventListener('econova-session-expired', handleSessionExpired);
  }, [syncAuthPath]);

  const openAuthView = useCallback(
    (view: AuthView, nextIntendedTab?: NavTab | null) => {
      if (nextIntendedTab !== undefined) {
        setIntendedTab(nextIntendedTab);
      }
      setAuthView(view);
      syncAuthPath(view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [syncAuthPath]
  );

  const closeAuthView = useCallback(() => {
    setAuthView(null);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const login = useCallback(
    async (payload: { email: string; password: string; rememberMe: boolean }) => {
      const { user: signedIn } = await econovaApi.auth.login(payload);
      setUser(signedIn);
      setHasRegisteredUsers(true);
      setAuthNotice(null);
      setAuthView(null);
      return signedIn;
    },
    []
  );

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      organization?: string;
      role: UserRole;
      preferredLanguage?: VoiceLanguage;
      password: string;
      confirmPassword: string;
    }) => {
      const { user: created } = await econovaApi.auth.register(payload);
      setUser(created);
      setHasRegisteredUsers(true);
      setAuthNotice(null);
      setAuthView(null);
      return created;
    },
    []
  );

  const signInWithGoogle = useCallback(async (requestedRole?: UserRole) => {
    const credential = await signInWithPopup(auth, googleProvider);
    const fbUser = credential.user;
    const profile = await syncFirebaseUserProfile(fbUser, requestedRole);
    const idToken = await fbUser.getIdToken();
    const { user: sessionUser } = await econovaApi.auth.firebaseSession(
      idToken,
      profile.role
    );
    setFirebaseUser(fbUser);
    setUser(sessionUser);
    setHasRegisteredUsers(true);
    setAuthNotice(null);
    setAuthView(null);
    return sessionUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await Promise.allSettled([econovaApi.auth.logout(), signOut(auth)]);
    } finally {
      setFirebaseUser(null);
      setUser(null);
      setIntendedTab(null);
      setAuthNotice('You have been signed out securely.');
      setAuthView('login');
      syncAuthPath('login');
    }
  }, [syncAuthPath]);

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        authReady,
        isAuthenticated: Boolean(user),
        isLoadingAuth,
        hasRegisteredUsers,
        authView,
        intendedTab,
        authNotice,
        setIntendedTab,
        openAuthView,
        closeAuthView,
        clearAuthNotice,
        login,
        register,
        signInWithGoogle,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      firebaseUser: null,
      authReady: true,
      isAuthenticated: false,
      isLoadingAuth: false,
      hasRegisteredUsers: true,
      authView: null,
      intendedTab: null,
      authNotice: null,
      setIntendedTab: () => {},
      openAuthView: () => {},
      closeAuthView: () => {},
      clearAuthNotice: () => {},
      login: async () => {
        throw new Error('AuthProvider not mounted');
      },
      register: async () => {
        throw new Error('AuthProvider not mounted');
      },
      signInWithGoogle: async () => {
        throw new Error('AuthProvider not mounted');
      },
      logout: async () => {},
      refreshSession: async () => {},
    };
  }
  return ctx;
}
