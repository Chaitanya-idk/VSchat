/**
 * Call sounds synthesised with Web Audio: no audio files to download, and they
 * work offline. Each returns a stop() function.
 */
let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

function tone(freqs: number[], start: number, dur: number, gain = 0.08) {
  const c = audio();
  const g = c.createGain();
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + 0.02);
  g.gain.setValueAtTime(gain, start + dur - 0.05);
  g.gain.linearRampToValueAtTime(0, start + dur);
  g.connect(c.destination);
  for (const f of freqs) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(g);
    o.start(start);
    o.stop(start + dur);
  }
}

function loop(pattern: (t: number) => void, every: number) {
  const c = audio();
  void c.resume().catch(() => {});
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    pattern(c.currentTime + 0.05);
  };
  tick();
  const id = window.setInterval(tick, every);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}

/** Incoming call: a soft two-note chime, plus vibration on phones. */
export function playRingtone() {
  const stopSound = loop((t) => {
    tone([659.25, 987.77], t, 0.18);
    tone([783.99, 1174.66], t + 0.22, 0.28);
    tone([659.25, 987.77], t + 0.9, 0.18);
    tone([783.99, 1174.66], t + 1.12, 0.28);
  }, 3000);
  const vib = navigator.vibrate ? window.setInterval(() => navigator.vibrate?.([300, 200, 300]), 3000) : 0;
  navigator.vibrate?.([300, 200, 300]);
  return () => {
    stopSound();
    clearInterval(vib);
    navigator.vibrate?.(0);
  };
}

/** Outgoing call: classic ring-back tone. */
export function playRingback() {
  return loop((t) => tone([440, 480], t, 1.6, 0.05), 4000);
}

export function playJoin() {
  const t = audio().currentTime + 0.02;
  tone([523.25], t, 0.12, 0.07);
  tone([783.99], t + 0.12, 0.18, 0.07);
}

export function playLeave() {
  const t = audio().currentTime + 0.02;
  tone([783.99], t, 0.12, 0.07);
  tone([392], t + 0.12, 0.22, 0.07);
}

/** Browsers only allow audio after a user gesture; call this from one. */
export function unlockAudio() {
  void audio().resume().catch(() => {});
}

/** Task alarm / finished timer: an insistent rising triple beep until stopped. */
export function playAlarm() {
  const stopSound = loop((t) => {
    for (let i = 0; i < 3; i++) tone([880 + i * 110, 1320 + i * 165], t + i * 0.22, 0.16, 0.09);
  }, 1100);
  const vib = navigator.vibrate ? window.setInterval(() => navigator.vibrate?.([200, 100, 200]), 1100) : 0;
  return () => {
    stopSound();
    clearInterval(vib);
    navigator.vibrate?.(0);
  };
}

/** Gentle reminder chime (plays once). */
export function playChime() {
  const c = audio();
  void c.resume().catch(() => {});
  const t = c.currentTime + 0.02;
  tone([1046.5], t, 0.18, 0.06);
  tone([1318.5], t + 0.16, 0.3, 0.06);
}
