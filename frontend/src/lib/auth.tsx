'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, publicPost, setToken } from './api';
import type { Term, User } from './types';

interface AuthResponse {
  access: string;
  refresh?: string;
  user: User;
  term?: Term;
}

interface RegisterPayload {
  school_name: string;
  school_address?: string;
  admin_name: string;
  email: string;
  phone: string;
  password: string;
  term_name: 'FIRST' | 'SECOND' | 'THIRD';
  term_academic_year: string;
  term_start_date: string;
  term_end_date: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<User>;
  registerSchool: (payload: RegisterPayload) => Promise<User>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api.get<User>('/auth/me/');
      setUser(me);
    } catch {
      setToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const { getToken } = await import('./api');
      if (!getToken()) {
        if (active) setLoading(false);
        return;
      }
      try {
        const me = await api.get<User>('/auth/me/');
        if (active) setUser(me);
      } catch {
        setToken(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await publicPost<AuthResponse>('/auth/login/', { identifier, password });
    setToken(data.access);
    setUser(data.user);
    return data.user;
  }, []);

  const registerSchool = useCallback(async (payload: RegisterPayload) => {
    const data = await publicPost<AuthResponse>('/auth/register/', payload);
    setToken(data.access);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, registerSchool, logout, refreshMe }),
    [user, loading, login, registerSchool, logout, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export function isAdmin(user: User | null | undefined): boolean {
  return user?.role === 'ADMIN';
}

export function hasModule(user: User | null | undefined, module: string): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'STAFF') return (user.permissions || []).includes(module);
  return false;
}
