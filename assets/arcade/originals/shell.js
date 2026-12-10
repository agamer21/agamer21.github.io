// Shared helpers for AG Originals games: canvas sizing, saves, sound, overlay, fullscreen.
(function () {
  const PREFIX = "agArcade.originals.";
  const AGO = {};

  AGO.load = (key, fallback) => {
    try { const v = localStorage.getItem(PREFIX + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  };
  AGO.save = (key, value) => { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch {} };

  // Canvas that fills the window at device pixel ratio. Game code draws in CSS pixels.
  AGO.canvas = (onResize) => {
    const c = document.getElementById("game");
    const ctx = c.getContext("2d");
    const state = { c, ctx, w: 0, h: 0, dpr: 1 };
    function resize() {
      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.w = window.innerWidth; state.h = window.innerHeight;
      c.width = Math.round(state.w * state.dpr); c.height = Math.round(state.h * state.dpr);
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      onResize && onResize(state.w, state.h);
    }
    window.addEventListener("resize", resize);
    resize();
    return state;
  };

  // Tiny synth so games need no audio files.
  let actx = null, muted = AGO.load("muted", false);
  AGO.sfx = (freq = 440, dur = 0.1, type = "square", vol = 0.08, slide = 0) => {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch {}
  };
  AGO.noise = (dur = 0.15, vol = 0.1) => {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const n = Math.floor(actx.sampleRate * dur), buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = actx.createBufferSource(), g = actx.createGain();
      g.gain.value = vol; s.buffer = buf; s.connect(g).connect(actx.destination); s.start();
    } catch {}
  };

  AGO.overlay = {
    el: () => document.getElementById("overlay"),
    show(result) {
      const r = document.getElementById("result");
      if (r && result !== undefined) r.textContent = result;
      this.el().hidden = false;
      const b = document.getElementById("play"); b && setTimeout(() => b.focus(), 50);
    },
    hide() { this.el().hidden = true; },
    get open() { return !this.el().hidden; },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const fs = document.getElementById("fs");
    fs && fs.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.().catch(() => {});
    });
    const mute = document.getElementById("mute");
    if (mute) {
      const label = () => (mute.textContent = muted ? "🔇" : "🔊");
      label();
      mute.addEventListener("click", () => { muted = !muted; AGO.save("muted", muted); label(); });
    }
  });

  AGO.rand = (a, b) => a + Math.random() * (b - a);
  AGO.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  window.AGO = AGO;
})();
