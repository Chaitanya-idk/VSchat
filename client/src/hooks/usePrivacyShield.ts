import { useEffect, useState } from 'react';

/**
 * Best-effort screenshot / screen-capture deterrent for the web.
 *
 * Browsers can't truly block OS screenshots (iOS/Android require a native app
 * for that). What this hook does:
 *  • hides content when the tab/app loses focus or goes to the background
 *    (app-switcher previews, many screen recorders, alt-tab snapshots)
 *  • detects PrintScreen and common screenshot shortcuts (Win+Shift+S, Cmd+Shift+3/4/5)
 *  • reports attempts through `onAttempt` so the other person can be notified
 *  • inside the iOS app: reacts to real screenshot / screen-recording events from
 *    the native layer (on Android the native app blocks capture outright)
 */
export function usePrivacyShield(onAttempt?: () => void, enabled = true) {
  const [shielded, setShielded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const hide = () => setShielded(true);
    // Clicking into an embedded player (watch party) moves focus into an iframe,
    // which fires window blur even though the app is still in front.
    const onBlur = () => setTimeout(() => document.activeElement?.tagName !== 'IFRAME' && hide(), 0);
    const show = () => setShielded(false);
    const onVis = () => (document.visibilityState === 'hidden' ? hide() : show());

    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const isShot =
        k === 'printscreen' ||
        (e.metaKey && e.shiftKey && ['3', '4', '5', 's'].includes(k)) ||
        (e.ctrlKey && e.shiftKey && k === 's');
      if (isShot) {
        hide();
        onAttempt?.();
        // Overwrite the clipboard in case PrintScreen copied the screen.
        navigator.clipboard?.writeText('').catch(() => {});
        setTimeout(show, 1500);
      }
    };

    // Native (Capacitor iOS) signals, dispatched by PrivacyGuard in AppDelegate.swift.
    const onNativeShot = () => {
      onAttempt?.();
      hide();
      setTimeout(show, 1500);
    };
    const onNativeCapture = (e: Event) => ((e as CustomEvent<boolean>).detail ? hide() : show());
    window.addEventListener('vschat:screenshot', onNativeShot);
    window.addEventListener('vschat:capture', onNativeCapture);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', show);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('keyup', onKey);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('vschat:screenshot', onNativeShot);
      window.removeEventListener('vschat:capture', onNativeCapture);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', show);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('keydown', onKey);
    };
  }, [enabled, onAttempt]);

  return shielded;
}
