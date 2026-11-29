import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { defaultShouldDehydrateQuery } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { persister, queryClient } from './lib/queryClient';
import App from './App';
import './index.css';

// iOS doesn't shrink the layout when the keyboard opens; track the visible area instead,
// so the chat header stays put and the composer sits right above the keyboard.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    document.documentElement.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
    if (vv.offsetTop > 0) window.scrollTo(0, 0);
  };
  fit();
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 1000 * 60 * 60 * 24,
        buster: 'v2',
        // The starred list can grow long; it is cheap to refetch, so keep it out of localStorage.
        dehydrateOptions: { shouldDehydrateQuery: (q) => q.queryKey[0] !== 'stars' && defaultShouldDehydrateQuery(q) },
      }}
    >
      <App />
    </PersistQueryClientProvider>
  </StrictMode>,
);
