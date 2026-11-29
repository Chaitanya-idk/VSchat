/** Ambient neon world behind the app: drifting light pools, a perspective grid floor, grain.
 *  Pure CSS, so it costs next to nothing compared with a WebGL canvas. */
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-bg">
      <div className="aurora aurora-a" />
      <div className="aurora aurora-b" />
      <div className="aurora aurora-c" />
      <div className="grid-floor" />
      <div className="grain" />
    </div>
  );
}
