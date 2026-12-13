// WebAudio synth sound kit for Dawnline Lake — every sound is generated,
// no audio files and no network. Created lazily on the first user gesture.
export function createAudioKit() {
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; } }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }
  function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  const sfx = {
    cast:   () => tone(700, 0.35, 'sine', 0.06, 180),
    plop:   () => { tone(320, 0.16, 'sine', 0.14, 90); tone(140, 0.2, 'triangle', 0.1, 70, 0.03); },
    bite:   () => { tone(1180, 0.12, 'square', 0.07); tone(1180, 0.12, 'square', 0.07, null, 0.16); },
    hook:   () => tone(520, 0.18, 'triangle', 0.14, 980),
    snap:   () => tone(1400, 0.25, 'sawtooth', 0.1, 120),
    catchJingle: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.13, null, i * 0.11)),
    coin:   () => { tone(1320, 0.1, 'square', 0.06); tone(1760, 0.18, 'square', 0.06, null, 0.08); },
    buy:    () => [784, 988, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.11, null, i * 0.08)),
    denied: () => tone(190, 0.25, 'square', 0.08, 140),
  };
  return { ensureAudio, sfx };
}
