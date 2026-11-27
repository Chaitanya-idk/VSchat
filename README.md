# VSChat

Private, end-to-end encrypted chat web app (works on desktop, Android and iOS browsers, installable as an app).

```
client/   React + Vite + Tailwind + Framer Motion   (UI, encryption happens here)
server/   Fastify + Socket.IO + Prisma              (auth, friends, ciphertext storage, realtime)
```

| Concern | Tech |
|---|---|
| Database | Supabase **PostgreSQL** (via Prisma) |
| File storage | Supabase **Storage** (`profile-media` public, `encrypted-media` private; created automatically) |
| Cache / presence | **Upstash Redis** (falls back to in-memory when `REDIS_URL` is empty) |
| Auth | Sign in with Google (verified email) + 15-min JWT access token + rotating httpOnly refresh cookie (reuse detection) |
| E2EE | Web Crypto: ECDH P-256 → HKDF → AES-256-GCM; per-file random keys; private key wrapped with the user's secret PIN (PBKDF2, never sent to the server) |

## 1. Create the services

**Supabase** (https://supabase.com → New project; save the database password)
1. *Connect* (top bar) → *ORMs → Prisma*: copy both URLs.
   - `DATABASE_URL` = Transaction pooler (port **6543**, keep `?pgbouncer=true`)
   - `DIRECT_URL` = Session pooler (port **5432**)
2. *Project Settings → API*: copy the **Project URL** → `SUPABASE_URL` and the **service_role** secret → `SUPABASE_SERVICE_ROLE_KEY`.

**Upstash** (https://console.upstash.com → Create Database → pick the region closest to Supabase)
- Copy the `rediss://…` connection string → `REDIS_URL`.

## 2. Google Sign-In

1. https://console.cloud.google.com → create a project → **APIs & Services → OAuth consent screen**: External, app name "VSChat", your email; add scopes `email`, `profile`, `openid`; **Publish app**.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   *Authorized JavaScript origins*: `http://localhost:5173` and your live URL (e.g. `https://vschat-gr3p.onrender.com`). No redirect URIs.
3. Copy the **Client ID** into `GOOGLE_CLIENT_ID` (server `.env` and Render). It is public by design; there is no client secret to store.

## 3. Configure

```bash
cd server
cp .env.example .env        # then fill in the values
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # run twice → JWT_ACCESS_SECRET / JWT_REFRESH_SECRET
npx prisma db push          # creates the tables in Supabase
```

## 4. Run

```bash
# terminal 1
cd server && npm run dev     # http://localhost:4000
# terminal 2
cd client && npm run dev     # http://localhost:5173
```

On a phone on the same Wi-Fi, open `http://<your-PC-IP>:5173` for chat. **Calls need HTTPS on phones** (browsers block camera/mic on plain http except on `localhost`), so test calls between two browsers on your PC, or deploy (step 6).

## 5. Calls

No extra account needed. Calls connect directly between devices using free public STUN servers, and media is always encrypted.
Call setup (SDP/ICE) is sealed with your chat key, so the server can't intercept a call.
Limitation: on some mobile-data or strict corporate networks a direct connection isn't possible and the call will fail to connect.
If that happens, you can add any TURN relay later via `TURN_URLS` / `TURN_USERNAME` / `TURN_CREDENTIAL`. No code change is needed.

## 6. Deploy (one HTTPS URL for web + API)

Push this folder to GitHub, then on https://render.com → *New → Blueprint* → pick the repo (`render.yaml` is included).
Fill in the same values as `server/.env`, plus `CLIENT_ORIGIN` = your Render URL. In production the server also serves the web app.
(Free Render instances sleep after inactivity; the first load after that takes about 30s.)

## 7. Native apps (real screenshot blocking)

Native projects live in `client/android` and `client/ios`. They load your deployed URL:
```bash
cd client
set CAP_SERVER_URL=https://your-app.onrender.com    # PowerShell: $env:CAP_SERVER_URL="https://…"
npm run android      # builds, syncs and opens Android Studio → Run ▶
npm run ios          # macOS + Xcode only
```
- **Android:** `FLAG_SECURE` makes screenshots and screen recordings come out black, and hides the app in the recent-apps view.
- **iOS:** Apple doesn't allow any app to block screenshots. The app covers itself while the screen is being recorded or mirrored and in the app switcher. It detects screenshots, and the other person is notified.

## Features by phase
- **Phase 1:** accounts, friends, E2EE chat and images, view-once photos, profiles, status and activity, caching.
- **Phase 2:** voice and video calls, screen sharing with audio, mute, camera on/off, front/back camera flip, mic/camera/speaker selection, echo cancellation and noise suppression, speaking indicators, connection-quality bars and adaptive bitrate, auto-reconnect when switching networks, a draggable self-view, a minimized call window so you can keep chatting, ringtones, incoming-call notifications, busy and missed-call handling, encrypted call history in the chat with call-back, Ctrl+Shift+M to mute, and the screen stays awake during calls.
- **Phase 3:** watch parties (YouTube or a direct video link) with shared play, pause and seek, drift correction, late-join sync and emoji reactions, all end-to-end encrypted. Also native Android and iOS shells and single-URL deployment.

## Security tests

```bash
cd server
npm run test:security          # all 85 checks
npm run test:security -- 06    # one category (file name contains "06")
```

85 automated checks in 11 categories (`server/test/security/`): authentication, authorization/IDOR, SQL injection, XSS, CSRF, session/JWT, API security, file uploads, password hashing, rate limiting, privacy. Each check states its scenario, expected secure behaviour and reproduction steps, and the run writes `server/SECURITY_REPORT.md` (git-ignored).

The suite never touches real data: it boots an embedded in-memory PostgreSQL (PGlite), uses in-memory file storage and cache, creates random synthetic accounts, and refuses to start if pointed at a non-local database.

## Security model (honest version)
- The server stores only ciphertext for messages and photos. It never receives your password (only a separate PBKDF2-derived auth key), so it cannot unwrap your private key.
- Forgetting your password means old messages cannot be decrypted. There is deliberately no recovery path.
- No forward secrecy yet (static ECDH keys). Compare **safety numbers** on a friend's profile to rule out key substitution.
- Screenshot prevention on the web is best-effort: blur on focus loss/backgrounding, screenshot-shortcut detection with notification to the sender, watermarks, no long-press save/print. Real blocking on iOS/Android requires wrapping in a native shell (Capacitor + `FLAG_SECURE`), planned later.
