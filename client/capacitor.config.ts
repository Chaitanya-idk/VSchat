import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Native Android / iOS shell (Phase 3).
 *
 * The app loads your deployed HTTPS site (CAP_SERVER_URL), so login cookies,
 * the API and websockets stay same-origin exactly as on the web, and updates
 * ship without a store release. The native layer adds what a website can't do:
 *  • Android: FLAG_SECURE blocks screenshots, screen recording and the
 *    recent-apps thumbnail (see MainActivity.java).
 *  • iOS: content is hidden while the screen is being recorded or mirrored and in
 *    the app switcher, and screenshots are detected and reported to your friend
 *    (iOS doesn't let any app block them outright).
 *
 *   CAP_SERVER_URL=https://your-app.onrender.com npx cap sync
 */
const url = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: 'app.vschat.chat',
  appName: 'VSChat',
  webDir: 'dist',
  backgroundColor: '#050812',
  server: url ? { url, cleartext: false, androidScheme: 'https' } : { androidScheme: 'https' },
  android: { allowMixedContent: false },
  ios: { contentInset: 'never', limitsNavigationsToAppBoundDomains: false },
};

export default config;
