import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { ConversationSummary, FriendsResponse } from '../lib/types';
import { useAuth } from '../store/auth';

export function useFriends() {
  const ready = useAuth((s) => s.status === 'ready');
  return useQuery({
    queryKey: ['friends'],
    queryFn: () => api<FriendsResponse>('/api/friends'),
    enabled: ready,
  });
}

export function useConversations() {
  const ready = useAuth((s) => s.status === 'ready');
  return useQuery({
    queryKey: ['conversations'],
    queryFn: () => api<{ conversations: ConversationSummary[] }>('/api/conversations').then((r) => r.conversations),
    enabled: ready,
  });
}

export function useFriend(id: string | undefined) {
  const { data } = useFriends();
  return data?.friends.find((f) => f.id === id);
}
