import { motion } from 'framer-motion';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Toaster } from './components/ui/Toaster';
import { AuthPage } from './pages/AuthPage';
import { ChatPage } from './pages/ChatPage';
import { FriendsPage } from './pages/FriendsPage';
import { UnlockPage } from './pages/UnlockPage';
import { useAuth } from './store/auth';

function Splash() {
  return (
    <div className="app-h flex flex-col items-center justify-center gap-4">
      <motion.img
        src="/favicon.svg"
        alt=""
        className="h-16 w-16"
        animate={{ scale: [1, 1.08, 1], rotate: [0, -4, 4, 0] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <p className="text-sm text-muted">Securing your connection…</p>
    </div>
  );
}

export default function App() {
  const status = useAuth((s) => s.status);
  const boot = useAuth((s) => s.boot);

  useEffect(() => {
    void boot();
  }, [boot]);

  return (
    <BrowserRouter>
      <Toaster />
      {status === 'loading' ? (
        <Splash />
      ) : status === 'locked' ? (
        <UnlockPage />
      ) : status === 'anon' ? (
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="/app" element={<AppShell />}>
            {/* On desktop the index shows Friends; on phones the sidebar list is the home screen. */}
            <Route index element={<FriendsPage />} />
            <Route path="friends" element={<FriendsPage />} />
            <Route path="dm/:friendId" element={<ChatPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      )}
    </BrowserRouter>
  );
}
