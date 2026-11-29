import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useRealtime } from '../../hooks/useRealtime';
import { cn } from '../../lib/format';
import { Sidebar } from './Sidebar';
import { SettingsModal } from '../settings/SettingsModal';
import { ProfileModalHost } from '../profile/ProfileModal';
import { CallLayer } from '../call/CallLayer';
import { Backdrop } from '../fx/Backdrop';
import { AlarmHost } from '../tasks/AlarmHost';

export function AppShell() {
  useRealtime();
  const { pathname } = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const atRoot = pathname === '/app' || pathname === '/app/';

  return (
    <div className="app-h relative flex overflow-hidden">
      <Backdrop />
      {/* On phones the sidebar is the home screen; on md+ it is always visible. */}
      <aside
        className={cn(
          'glass relative z-10 w-full shrink-0 border-r border-white/[0.06] md:flex md:w-[300px] lg:w-[320px]',
          atRoot ? 'flex' : 'hidden',
        )}
      >
        <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      </aside>

      <main className={cn('relative z-10 min-w-0 flex-1', atRoot ? 'hidden md:flex' : 'flex')}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={pathname}
            className="flex min-w-0 flex-1 flex-col"
            style={{ transformPerspective: 1400 }}
            initial={{ opacity: 0, x: 40, rotateY: -8, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, rotateY: 0, scale: 1 }}
            exit={{ opacity: 0, x: -20, rotateY: 5, scale: 0.99 }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ProfileModalHost />
      <CallLayer />
      <AlarmHost />
    </div>
  );
}
