import { motion } from 'framer-motion';
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Toaster } from './components/ui/Toaster';
import { Backdrop } from './components/fx/Backdrop';
import { AuthPage } from './pages/AuthPage';
import { ChatPage } from './pages/ChatPage';
import { FriendsPage } from './pages/FriendsPage';
import { UnlockPage } from './pages/UnlockPage';
import { useAuth } from './store/auth';

const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

function Splash() {
  return (
    <div className="app-h flex flex-col items-center justify-center gap-4">
      <Backdrop />
      <div className="relative z-10 flex flex-col items-center gap-6">
        <motion.div
          style={{ transformPerspective: 600 }}
          animate={{ rotateY: [0, 360], scale: [1, 1.06, 1] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          className="neon-spin rounded-full p-1"
        >
          <span className="orb block h-20 w-20" />
        </motion.div>
        <p className="text-sm font-semibold tracking-wide text-muted">Securing your connection…</p>
      </div>
    </div>
  );
}

export default function App() {
  const status = useAuth((s) => s.status);
  const boot = useAuth((s) => s.boot);

  // The admin panel has its own login and never touches the user session.
  const isAdmin = window.location.pathname.startsWith('/admin');

  useEffect(() => {
    if (!isAdmin) void boot();
  }, [boot, isAdmin]);

  // Dev only: preview the signed-out landing page without signing out.
  if (import.meta.env.DEV && window.location.pathname === '/welcome') return <AuthPage />;

  if (isAdmin)
    return (
      <Suspense fallback={<Splash />}>
        <AdminPage />
      </Suspense>
    );

  return (
    <BrowserRouter>
      <Toaster />
      {status === 'loading' ? (
        <Splash />
      ) : status === 'locked' ? (
        <UnlockPage />
      ) : status === 'anon' ? (
        <Routes>
          <Route path="/login" element={<AuthPage />} />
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
