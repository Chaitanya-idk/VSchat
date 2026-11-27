import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

/**
 * Profile, friends and conversation lists are cached in localStorage, so the app
 * opens instantly and shows the last known state before the network answers.
 * Message contents are never stored in plaintext.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: 1000 * 60 * 60 * 24, refetchOnWindowFocus: true, retry: 1 },
  },
});

export const persister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: 'vschat-cache',
  throttleTime: 1000,
});
