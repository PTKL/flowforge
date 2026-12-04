import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokenStore } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!tokenStore.get()) {
      setReady(true);
      return;
    }
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => tokenStore.set(null))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const onLogout = () => {
      tokenStore.set(null);
      setUser(null);
    };
    window.addEventListener('flowforge:logout', onLogout);
    return () => window.removeEventListener('flowforge:logout', onLogout);
  }, []);

  const signIn = useCallback(async (mode, email, password) => {
    const data = await api(`/auth/${mode}`, { method: 'POST', body: { email, password } });
    tokenStore.set(data.token);
    setUser(data.user);
  }, []);

  const signOut = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, signIn, signOut }), [user, ready, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
