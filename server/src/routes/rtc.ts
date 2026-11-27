import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth.js';
import { env } from '../env.js';

interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const STUN: IceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/**
 * ICE servers for WebRTC. STUN finds a direct path; TURN relays the (still
 * DTLS-SRTP encrypted) media when a direct path is impossible, which is common
 * on mobile data. The relay only ever sees encrypted packets.
 */
async function iceServers(): Promise<{ iceServers: IceServer[]; relay: boolean }> {
  if (env.TURN_URLS) {
    return {
      iceServers: [
        ...STUN,
        {
          urls: env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean),
          username: env.TURN_USERNAME,
          credential: env.TURN_CREDENTIAL,
        },
      ],
      relay: true,
    };
  }
  return { iceServers: STUN, relay: false };
}

export async function rtcRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);
  app.get('/api/rtc/ice', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return iceServers();
  });
}
