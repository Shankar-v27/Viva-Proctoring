import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AUTH_USER_STORAGE_KEY,
  clearAuthStorage,
  getStoredAuthToken,
  setStoredAuthToken,
} from '@/lib/api/client';
import {
  getCurrentUser,
  loginManagement as apiLoginManagement,
  loginStudent as apiLoginStudent,
  logoutUser as apiLogoutUser,
} from '@/lib/api/endpoints';
import type { LoginRequest, Role, UserProfile } from '@/types/api';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isManagement: boolean;
  isStudent: boolean;
  hasRole: (roles: Role[]) => boolean;
  loginManagement: (credentials: LoginRequest) => Promise<UserProfile>;
  loginStudent: (credentials: LoginRequest) => Promise<UserProfile>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readCachedUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

function writeCachedUser(user: UserProfile | null): void {
  if (typeof window === 'undefined') return;
  if (user) {
    window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const [user, setUser] = useState<UserProfile | null>(() => (getStoredAuthToken() ? readCachedUser() : null));
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredAuthToken()));

  useEffect(() => {
    const existingToken = getStoredAuthToken();
    if (!existingToken) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    getCurrentUser()
      .then((profile) => {
        if (!cancelled) {
          setUser(profile);
          writeCachedUser(profile);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearAuthStorage();
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      clearAuthStorage();
      setToken(null);
      setUser(null);
    };
    window.addEventListener('airoute:unauthorized', onUnauthorized);
    return () => window.removeEventListener('airoute:unauthorized', onUnauthorized);
  }, []);

  const loginManagement = useCallback(async (credentials: LoginRequest): Promise<UserProfile> => {
    const res = await apiLoginManagement(credentials);
    setStoredAuthToken(res.token);
    writeCachedUser(res.user);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const loginStudent = useCallback(async (credentials: LoginRequest): Promise<UserProfile> => {
    const res = await apiLoginStudent(credentials);
    setStoredAuthToken(res.token);
    writeCachedUser(res.user);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    await apiLogoutUser();
    clearAuthStorage();
    setToken(null);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (roles: Role[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(token && user),
      isLoading,
      isManagement: Boolean(user && (user.role === 'ADMIN' || user.role === 'TEACHER')),
      isStudent: Boolean(user && user.role === 'STUDENT'),
      hasRole,
      loginManagement,
      loginStudent,
      logout,
    }),
    [user, token, isLoading, hasRole, loginManagement, loginStudent, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
