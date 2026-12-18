import { useCallback, useEffect, useState } from 'react';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

// Strict in-memory token cache (never stored in localStorage/sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;

type AuthListener = (state: { user: User | null; accessToken: string | null }) => void;
const listeners = new Set<AuthListener>();

function emitAuthChange(user: User | null, accessToken: string | null) {
  for (const listener of listeners) {
    listener({ user, accessToken });
  }
}

export const initGoogleWorkspaceAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export const googleWorkspaceSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  if (isSigningIn) {
    return null;
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    emitAuthChange(result.user, cachedAccessToken);
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleWorkspaceAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const invalidateGoogleWorkspaceToken = () => {
  cachedAccessToken = null;
  emitAuthChange(auth.currentUser, null);
};

export const googleWorkspaceSignOut = async () => {
  cachedAccessToken = null;
  await auth.signOut();
  emitAuthChange(null, null);
};

export function useGoogleWorkspaceAuth() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribeFirebase = initGoogleWorkspaceAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );

    const handleSync: AuthListener = ({ user: nextUser, accessToken }) => {
      if (nextUser && accessToken) {
        setUser(nextUser);
        setToken(accessToken);
        setNeedsAuth(false);
      } else {
        setUser(nextUser);
        setToken(null);
        setNeedsAuth(true);
      }
      setIsCheckingAuth(false);
    };

    listeners.add(handleSync);
    return () => {
      unsubscribeFirebase();
      listeners.delete(handleSync);
    };
  }, []);

  const signIn = useCallback(async () => {
    if (isSigningIn) return null;
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleWorkspaceSignIn();
      if (result) {
        setToken(result.accessToken);
        setUser(result.user);
        setNeedsAuth(false);
        return result;
      }
      return null;
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setAuthNotice(
          'Google sign-in window was closed before finishing. Click Sign in with Google to try again.'
        );
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthNotice(
          'Your browser blocked the Google sign-in pop-up. Please allow pop-ups for this site and try again.'
        );
        return null;
      }
      if (code === 'auth/network-request-failed') {
        setAuthNotice(
          'Network error during Google sign-in. Check your connection and try again.'
        );
        return null;
      }
      console.warn('Google Workspace sign-in failed:', err);
      setAuthNotice('Google sign-in did not complete. Please try again.');
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await googleWorkspaceSignOut();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  }, []);

  const handleUnauthorized = useCallback((message?: string) => {
    invalidateGoogleWorkspaceToken();
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice(
      message || 'Your Google session expired. Please sign in with Google again to continue.'
    );
  }, []);

  return {
    isCheckingAuth,
    needsAuth,
    token,
    user,
    isLoggingIn,
    authNotice,
    setAuthNotice,
    signIn,
    signOut,
    handleUnauthorized,
  };
}
