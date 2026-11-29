/** Google Identity Services ("Sign in with Google") loader and button. */
import { api } from './api';

interface GsiButtonOptions {
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; cancel_on_tap_outside?: boolean; itp_support?: boolean }): void;
          renderButton(el: HTMLElement, o: GsiButtonOptions): void;
          disableAutoSelect(): void;
        };
      };
    };
  }
}

let script: Promise<void> | null = null;
let clientId: Promise<string | null> | null = null;

function loadScript() {
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      script = null;
      reject(new Error('Could not reach Google. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return script;
}

/** The OAuth client id is public config served by our API, so it is not baked into the build. */
export function googleClientId() {
  clientId ??= api<{ googleClientId: string | null }>('/api/config')
    .then((c) => c.googleClientId)
    .catch(() => {
      clientId = null;
      return null;
    });
  return clientId;
}

export async function renderGoogleButton(el: HTMLElement, onCredential: (credential: string) => void) {
  const id = await googleClientId();
  if (!id) throw new Error('Google sign-in is not set up on this server yet.');
  await loadScript();
  const g = window.google!.accounts.id;
  g.initialize({ client_id: id, callback: (r) => onCredential(r.credential), ux_mode: 'popup', auto_select: false, itp_support: true });
  // Google draws the button at a fixed pixel width, so redraw it whenever its slot
  // changes size (the card animates in and the layout reflows on resize).
  let drawn = 0;
  const draw = () => {
    const w = Math.max(200, Math.min(400, Math.floor(el.clientWidth || 320)));
    if (Math.abs(w - drawn) < 4) return;
    drawn = w;
    el.replaceChildren();
    g.renderButton(el, { theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center', width: w });
  };
  draw();
  const ro = new ResizeObserver(draw);
  ro.observe(el);
  return () => ro.disconnect();
}

/** After logout, stop Google from silently picking the same account next time. */
export function googleSignOut() {
  window.google?.accounts.id.disableAutoSelect();
}
