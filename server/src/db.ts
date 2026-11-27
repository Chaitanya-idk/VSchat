import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export function conversationId(a: string, b: string) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** Fields of a user that are safe to show to other people. */
export const publicUserSelect = {
  id: true,
  username: true,
  displayName: true,
  bio: true,
  avatarUrl: true,
  bannerUrl: true,
  accentColor: true,
  presence: true,
  customStatus: true,
  statusEmoji: true,
  activityType: true,
  activityName: true,
  activityStart: true,
  publicKey: true,
  createdAt: true,
} as const;
