export type Status = 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE';
export type Presence = 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE';
export type ActivityType = 'PLAYING' | 'LISTENING' | 'WATCHING' | 'STREAMING' | 'CODING' | 'CUSTOM';

interface ProfileFields {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  accentColor: string;
  customStatus: string;
  statusEmoji: string;
  activityType: ActivityType | null;
  activityName: string | null;
  activityStart: string | null;
  publicKey: string;
  createdAt: string;
}

export interface PublicUser extends ProfileFields {
  status: Status;
}

export interface Me extends ProfileFields {
  email: string;
  presence: Presence;
  wrappedPrivKey: string;
  keySalt: string;
  keyIv: string;
}

export type MessageType = 'TEXT' | 'IMAGE' | 'VIEW_ONCE' | 'CALL';

export interface WireMessage {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  type: MessageType;
  ciphertext: string;
  iv: string;
  hasMedia: boolean;
  viewedAt: string | null;
  readAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface MediaPayload {
  t: 'image';
  fileKey: string;
  fileIv: string;
  mime: string;
  w: number;
  h: number;
  size: number;
  caption?: string;
}

export type CallOutcome = 'completed' | 'missed' | 'declined' | 'cancelled' | 'failed';

export interface CallPayload {
  t: 'call';
  video: boolean;
  outcome: CallOutcome;
  duration: number; // seconds
}

export type Payload = { t: 'text'; text: string } | MediaPayload | CallPayload;

export interface ChatMessage extends WireMessage {
  payload: Payload | null; // null = unreadable / deleted / consumed
  pending?: boolean;
  failed?: boolean;
}

export interface FriendRequest {
  id: string;
  user: PublicUser;
  createdAt: string;
}

export interface FriendsResponse {
  friends: PublicUser[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export interface ConversationSummary {
  friendId: string;
  lastMessage: WireMessage;
  unread: number;
}
