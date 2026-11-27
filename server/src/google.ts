import { OAuth2Client } from 'google-auth-library';
import { env } from './env.js';

/** The claims VSChat uses from a verified Google ID token. */
export interface GoogleIdentity {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

/**
 * Verifies a Google Sign-In credential (ID token): Google's signature, issuer,
 * audience (= our OAuth client id) and expiry. Throws on anything invalid.
 */
export type GoogleVerifier = (credential: string) => Promise<GoogleIdentity>;

const client = new OAuth2Client();

export const verifyGoogleCredential: GoogleVerifier = async (credential) => {
  if (!env.GOOGLE_CLIENT_ID) throw new Error('Google sign-in is not configured');
  const ticket = await client.verifyIdToken({ idToken: credential, audience: env.GOOGLE_CLIENT_ID });
  const p = ticket.getPayload();
  if (!p?.sub || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) throw new Error('Invalid Google token');
  return { sub: p.sub, email: p.email, email_verified: p.email_verified, name: p.name, picture: p.picture };
};

/** Only Google's own photo CDN may be fetched for avatars (prevents SSRF via a crafted picture URL). */
export function googlePhotoUrl(picture: string | undefined): string | null {
  if (!picture) return null;
  try {
    const u = new URL(picture);
    if (u.protocol !== 'https:' || !/^lh\d+\.googleusercontent\.com$/.test(u.hostname)) return null;
    // Ask for a 256px square instead of Google's 96px default.
    u.pathname = u.pathname.replace(/=s\d+(-c)?$/, '');
    return `${u.origin}${u.pathname}=s256-c`;
  } catch {
    return null;
  }
}
