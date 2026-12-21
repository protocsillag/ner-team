// Hangeffektek WebAudio-val (nincs hangfájl) + rezgés.
(function () {
  'use strict';
  let ctx = null;
  let muted = localStorage.getItem('ner-muted') === '1';

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, { type = 'square', vol = 0.12, at = 0, slide = 0 } = {}) {
    if (muted) return;
    const c = ac(); if (!c) return;
    const t0 = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function noise(dur, vol = 0.1, at = 0) {
    if (muted) return;
    const c = ac(); if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = buf;
    const g = c.createGain(); g.gain.value = vol;
    s.connect(g).connect(c.destination);
    s.start(c.currentTime + at);
  }

  function vib(p) { if (!muted && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }

  const S = {
    unlock() { ac(); },
    isMuted: () => muted,
    setMuted(m) { muted = !!m; localStorage.setItem('ner-muted', muted ? '1' : '0'); },
    click() { tone(220, 0.05, { type: 'square', vol: 0.08 }); vib(10); },
    clack() { tone(140, 0.07, { type: 'triangle', vol: 0.15 }); noise(0.03, 0.05); vib(15); },
    good() { tone(660, 0.08, { type: 'square', vol: 0.07 }); tone(990, 0.1, { type: 'square', vol: 0.07, at: 0.07 }); },
    success() { tone(523, 0.09, { vol: 0.08 }); tone(659, 0.09, { vol: 0.08, at: 0.08 }); tone(784, 0.16, { vol: 0.08, at: 0.16 }); vib(30); },
    fail() { tone(180, 0.35, { type: 'sawtooth', vol: 0.12, slide: -120 }); vib([120, 60, 120]); },
    miss() { tone(260, 0.09, { type: 'square', vol: 0.07 }); tone(200, 0.14, { type: 'square', vol: 0.07, at: 0.09 }); vib([40, 40, 40]); },
    tick() { tone(1200, 0.03, { type: 'square', vol: 0.04 }); },
    alarm() { for (let i = 0; i < 3; i++) { tone(880, 0.12, { type: 'sawtooth', vol: 0.08, at: i * 0.24 }); tone(587, 0.12, { type: 'sawtooth', vol: 0.08, at: i * 0.24 + 0.12 }); } vib([100, 50, 100, 50, 200]); },
    whoosh() { noise(0.25, 0.08); },
    cleared() { tone(784, 0.08, { vol: 0.08 }); tone(1046, 0.18, { vol: 0.08, at: 0.08 }); vib(40); },
    levelup() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.15, { type: 'triangle', vol: 0.12, at: i * 0.12 })); vib([60, 40, 60]); },
    gameover() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, { type: 'sawtooth', vol: 0.1, at: i * 0.25 })); vib(600); },
    freeze() { tone(1500, 0.2, { type: 'sine', vol: 0.05, slide: -900 }); },
  };
  window.NerSound = S;
})();
