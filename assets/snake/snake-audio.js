/* THE SNAKE — synthesized snake sound design (Web Audio, no external files).
   Starts only after the browser allows audio (first user gesture when required). */
(function (global) {
  'use strict';
  var AC = global.AudioContext || global.webkitAudioContext;
  var ctx = null, master = null, wet = null, noiseBuf = null;
  var muted = false, unlocked = false, pendingIntro = false, introDone = false;
  var last = {};            // per-sound rate limiting
  var KEY = 'snake-muted';

  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) {}

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function build() {
    if (ctx || !AC) return !!ctx;
    try { ctx = new AC(); } catch (e) { return false; }
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.85;
    master.connect(comp); comp.connect(ctx.destination);
    // short generated room reverb for a cinematic tail
    var len = ctx.sampleRate * 1.7, imp = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = imp.getChannelData(c);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    var conv = ctx.createConvolver(); conv.buffer = imp;
    wet = ctx.createGain(); wet.gain.value = 0.22;
    conv.connect(wet); wet.connect(master);
    wet.input = conv;
    // 3s of white noise reused by every sound
    var nl = ctx.sampleRate * 3; noiseBuf = ctx.createBuffer(1, nl, ctx.sampleRate);
    var nd = noiseBuf.getChannelData(0);
    for (var j = 0; j < nl; j++) nd[j] = Math.random() * 2 - 1;
    return true;
  }

  function noise(rate) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    s.playbackRate.value = rate || 1;
    return s;
  }
  function out(node, reverb) {
    node.connect(master);
    if (reverb) { var g = ctx.createGain(); g.gain.value = reverb; node.connect(g); g.connect(wet.input); }
  }
  function ok(name, gap) {
    var n = performance.now();
    if (last[name] && n - last[name] < gap) return false;
    last[name] = n; return true;
  }
  function live() { return ctx && ctx.state === 'running' && !muted; }

  /* breathy "sssshh": filtered noise with organic amplitude flutter */
  function hiss(dur, vol, bright, t0) {
    var t = (t0 || ctx.currentTime), src = noise(rnd(0.85, 1.15));
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
    var b1 = ctx.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = 5200 * bright; b1.Q.value = 0.8;
    var b2 = ctx.createBiquadFilter(); b2.type = 'bandpass'; b2.frequency.value = 8400 * bright; b2.Q.value = 1.1;
    var g2 = ctx.createGain(); g2.gain.value = 0.55;
    var mix = ctx.createGain(); mix.gain.value = 1;
    src.connect(hp); hp.connect(b1); hp.connect(b2); b2.connect(g2);
    b1.connect(mix); g2.connect(mix);
    // flutter LFOs
    var env = ctx.createGain(); env.gain.value = 0;
    var lfo = ctx.createOscillator(); lfo.frequency.value = rnd(22, 36);
    var lfoG = ctx.createGain(); lfoG.gain.value = vol * 0.22;
    var lfo2 = ctx.createOscillator(); lfo2.frequency.value = rnd(3, 5.5);
    var lfo2G = ctx.createGain(); lfo2G.gain.value = vol * 0.18;
    lfo.connect(lfoG); lfoG.connect(env.gain); lfo2.connect(lfo2G); lfo2G.connect(env.gain);
    mix.connect(env); out(env, 0.5);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + Math.min(0.14, dur * 0.25));
    env.gain.setValueAtTime(vol, t + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var off = Math.random() * 2;
    src.start(t, off); lfo.start(t); lfo2.start(t);
    src.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05); lfo2.stop(t + dur + 0.05);
  }

  /* dry scales on a surface: a handful of tiny band-passed grains */
  function rustle(dur, vol, t0) {
    var t = (t0 || ctx.currentTime), n = Math.max(3, Math.round(dur * 26));
    for (var i = 0; i < n; i++) {
      var gt = t + (i / n) * dur + rnd(0, 0.018), gl = rnd(0.014, 0.04);
      var s = noise(rnd(0.8, 1.4)), f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = rnd(1300, 3400); f.Q.value = rnd(0.9, 2.2);
      var g = ctx.createGain();
      var shape = Math.sin(Math.PI * (i / n));            // swell in and out
      var v = vol * (0.35 + 0.65 * shape) * rnd(0.5, 1);
      g.gain.setValueAtTime(0.0001, gt);
      g.gain.linearRampToValueAtTime(v, gt + gl * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, gt + gl);
      s.connect(f); f.connect(g); out(g, 0.15);
      s.start(gt, Math.random() * 2); s.stop(gt + gl + 0.02);
    }
  }

  function thump(t, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); out(g, 0.35); o.start(t); o.stop(t + 0.42);
  }
  function crack(t, vol) {                                   // glass-hard transient
    var s = noise(1.3), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    s.connect(hp); hp.connect(g); out(g, 0.5); s.start(t, Math.random() * 2); s.stop(t + 0.12);
    [2350, 3720].forEach(function (f, i) {                    // tiny glassy ring
      var o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f * rnd(0.97, 1.03);
      og.gain.setValueAtTime(vol * 0.12, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.22 + i * 0.08);
      o.connect(og); out(og, 0.6); o.start(t); o.stop(t + 0.4);
    });
  }
  function slap(t, vol) {                                    // body/skin hitting the glass
    var s = noise(0.7), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    s.connect(lp); lp.connect(g); out(g, 0.25); s.start(t, Math.random() * 2); s.stop(t + 0.15);
  }

  var API = {
    get muted() { return muted; },
    get ready() { return unlocked; },
    isSupported: !!AC,

    /* call from a user gesture (or any time — it is a no-op until allowed) */
    unlock: function () {
      if (!AC) return;
      if (!build()) return;
      var done = function () {
        unlocked = ctx.state === 'running';
        if (unlocked && pendingIntro) { pendingIntro = false; API.intro(); }
      };
      if (ctx.state === 'suspended') ctx.resume().then(done, function () {}); else done();
    },
    /* try to start audio right away; browsers that block it will retry on the first gesture */
    attempt: function () { if (AC && build()) { unlocked = ctx.state === 'running'; } return unlocked; },

    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) {}
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.04);
      if (!muted) API.unlock();
    },
    toggle: function () { API.setMuted(!muted); return muted; },

    /* cinematic opening: sub swell + air + long hiss + scale rustle */
    intro: function () {
      if (introDone) return;
      if (!live()) { pendingIntro = true; return; }
      introDone = true;
      var t = ctx.currentTime + 0.05;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(36, t); o.frequency.exponentialRampToValueAtTime(58, t + 2.4);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + 1.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
      o.connect(g); out(g, 0.4); o.start(t); o.stop(t + 3);
      var w = noise(0.6), lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(3200, t + 1.5);
      var wg = ctx.createGain();
      wg.gain.setValueAtTime(0.0001, t); wg.gain.linearRampToValueAtTime(0.16, t + 1.1); wg.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      w.connect(lp); lp.connect(wg); out(wg, 0.5); w.start(t, 0.3); w.stop(t + 2.4);
      rustle(1.7, 0.07, t + 0.25);
      hiss(1.5, 0.2, 1, t + 0.8);
      hiss(0.5, 0.1, 1.15, t + 2.05);
    },

    hiss: function (level) {                                  // subtle reaction hiss
      if (!live() || !ok('hiss', 1400)) return;
      level = level || 0.5;
      hiss(rnd(0.45, 0.85) * (0.6 + level), 0.08 + 0.12 * level, rnd(0.9, 1.1));
    },
    rustle: function (speed) {                                // movement across the screen
      if (!live() || !ok('rustle', 900)) return;
      rustle(rnd(0.35, 0.7), 0.025 + 0.05 * Math.min(1, speed || 0.5));
    },
    flick: function () {                                      // tongue tick
      if (!live() || !ok('flick', 2500)) return;
      var t = ctx.currentTime; hiss(0.12, 0.05, 1.3, t);
    },
    strike: function () {                                     // lunge whoosh + impact
      if (!live()) return;
      var t = ctx.currentTime;
      hiss(0.22, 0.16, 1.25, t);                              // inhaled "tss" as it launches
      var tt = t + 0.17;
      thump(tt, 0.85); slap(tt, 0.5); crack(tt, 0.42);
      hiss(0.5, 0.09, 0.95, tt + 0.1);
    },
    shake: function () {                                      // rattle + angry hiss
      if (!live() || !ok('shake', 1200)) return;
      var t = ctx.currentTime, dur = rnd(0.8, 1.05);
      var s = noise(1.2), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4300; bp.Q.value = 1.4;
      var amp = ctx.createGain(); amp.gain.value = 0;
      var lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = rnd(20, 27);
      var lg = ctx.createGain(); lg.gain.value = 0.11;
      var env = ctx.createGain(); env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(1, t + 0.08); env.gain.setValueAtTime(1, t + dur * 0.7);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      lfo.connect(lg); lg.connect(amp.gain);
      amp.gain.value = 0.12;
      s.connect(bp); bp.connect(amp); amp.connect(env); out(env, 0.35);
      s.start(t, Math.random() * 2); lfo.start(t); s.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
      hiss(dur * 0.9, 0.16, 1.05, t + 0.05);
    }
  };

  /* browsers that need a gesture: unlock on the first real one, then remove the listeners */
  var evs = ['pointerdown', 'touchend', 'click', 'keydown'];
  function onGesture() {
    API.unlock();
    if (ctx && ctx.state === 'running') evs.forEach(function (e) { removeEventListener(e, onGesture, true); });
  }
  evs.forEach(function (e) { addEventListener(e, onGesture, true); });

  global.SnakeAudio = API;
})(window);
