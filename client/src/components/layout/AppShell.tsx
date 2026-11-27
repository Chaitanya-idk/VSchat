import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useRealtime } from '../../hooks/useRealtime';
import { cn } from '../../lib/format';
import { Sidebar } from './Sidebar';
import { SettingsModal } from '../settings/SettingsModal';
import { ProfileModalHost } from '../profile/ProfileModal';
import { CallLayer } from '../call/CallLayer';

export function AppShell() {
  useRealtime();
  const { pathname } = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const atRoot = pathname === '/app' || pathname === '/app/';

  return (
    <div className="app-h flex overflow-hidden bg-bg">
      {/* On phones the sidebar is the home screen; on md+ it is always visible. */}
      <aside
        className={cn(
          'w-full shrink-0 border-r border-line bg-panel md:flex md:w-[300px] lg:w-[320px]',
          atRoot ? 'flex' : 'hidden',
        )}
      >
        <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      </aside>

      <main className={cn('relative min-w-0 flex-1', atRoot ? 'hidden md:flex' : 'flex')}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={pathname}
            className="flex min-w-0 flex-1 flex-col"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ProfileModalHost />
      <CallLayer />
    </div>
  );
}
