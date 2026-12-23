// The two soft notes at the end of a rest. Made in the phone, so there's no
// sound file to load. A phone only lets a page play sound after a touch, so
// ticking a set (which starts the rest) gets it ready.

let ctx: AudioContext | null = null;

export function readySound(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}

export function playRestOver(): void {
  const c = ctx;
  if (!c || c.state !== 'running') return;
  try {
    [660, 880].forEach((hz, i) => {
      const at = c.currentTime + i * 0.18;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      osc.connect(gain).connect(c.destination);
      osc.start(at);
      osc.stop(at + 0.34);
    });
  } catch {
    /* silence is fine */
  }
}
