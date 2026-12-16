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

export const googleWorkspaceSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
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
      console.error('Google Workspace sign-in error:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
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
