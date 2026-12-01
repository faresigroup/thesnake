/* THE SNAKE — interactive living snake.
   Canvas renderer: baked scale texture mapped along a follow-the-leader spine,
   directional specular pass, soft contact shadow, anatomical head, tongue,
   strike + shake reactions. The canvas never receives pointer events. */
(function () {
  'use strict';

  var REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COARSE = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
  var AUDIO = window.SnakeAudio;
  var TAU = Math.PI * 2;

  /* areas that provoke a strike when the cursor / finger enters them */
  var ZONES = '.hero-btns a, .pricing-card, .about-img-frame, .form-submit, .show-stage, .archive-item:nth-child(7n+3)';
  /* text the snake fades away from so reading is never blocked */
  var TEXTY = 'p,h1,h2,h3,h4,li,label,input,textarea,select,.testimonial-quote,.pricing-price';

  /* ---------- helpers ---------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wrap(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { t = clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var rand = mulberry(20260);
  function rr(a, b) { return a + Math.random() * (b - a); }

  /* ---------- canvas ---------- */
  var canvas = document.createElement('canvas');
  canvas.id = 'snake-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, DPR = 1, qual = 1;

  function resize() {
    W = innerWidth; H = innerHeight;
    DPR = Math.min(devicePixelRatio || 1, COARSE ? 1.75 : 2) * qual;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  }

  /* ---------- geometry ---------- */
  var LEN, MAXW, STEP, N;
  function sizeSnake() {
    var narrow = innerWidth < 700;
    LEN = narrow ? clamp(innerWidth * 1.0, 340, 520) : clamp(Math.min(innerWidth * 0.66, innerHeight * 1.05), 330, 800);
    MAXW = LEN / (narrow ? 18 : 26);
    STEP = Math.max(4, MAXW / 5.2);
    N = Math.floor(LEN / STEP);
  }
  function widthAt(t) {                                       // 0 = neck, 1 = tail tip
    if (t < 0.12) return MAXW * (0.6 + 0.4 * Math.sin(t / 0.12 * Math.PI / 2));
    if (t < 0.52) return MAXW;
    var k = (t - 0.52) / 0.48;
    return MAXW * (0.035 + 0.965 * Math.pow(1 - k, 0.85));
  }

  /* ---------- skin texture (ball-python style, drawn scale by scale) ---------- */
  var SKIN = null, TEXSCALE = 2, TH = 128;
  function vnoise(x, y, seed) {                               // cheap value noise
    function h(i, j) { var n = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n); }
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  function skinColor(u, th, P) {
    var k = Math.floor(u / P), x = (u - k * P) / P;
    var jr = Math.sin(k * 12.9898) * 0.5 + 0.5, jw = Math.sin(k * 78.233) * 0.5 + 0.5;
    var deg = th * 180 / Math.PI, ad = Math.abs(deg);
    var n = vnoise(u / 38, deg / 22, 3) - 0.5, n2 = vnoise(u / 11, deg / 9, 9) - 0.5;
    // dark saddle blotch: dorsal, with a tan keyhole inside
    var wx = 0.33 + jw * 0.08, wth = 58 + jr * 12;
    var d = Math.sqrt(Math.pow((x - 0.5) / wx, 2) + Math.pow(deg / wth, 2)) + n * 0.5 + n2 * 0.18;
    var tan = [138, 96, 44], dark = [24, 15, 9], rim = [70, 44, 22], key = [120, 82, 38];
    function ss(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
    function mix(c1, c2, t) { return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)]; }
    var c = mix(dark, rim, ss(0.55, 0.78, d));
    c = mix(c, tan, ss(0.76, 1.0, d));
    c = mix(c, key, 1 - ss(0.1, 0.3, d));
    if (d > 0.9) {
      var ls = Math.pow((x - (0.5 + (jr - .5) * .2)) / 0.16, 2) + Math.pow((ad - 68) / 11, 2) + n * 0.6;
      c = mix(c, [40, 26, 15], 1 - ss(0.6, 1.1, ls));
    }
    var r = c[0], g = c[1], b = c[2];
    if (ad > 74) { var q = (ad - 74) / 16; r = lerp(r, 196, q * .55); g = lerp(g, 172, q * .55); b = lerp(b, 128, q * .55); }
    return [r, g, b, n2];
  }
  function makeSkin() {
    var TW = Math.ceil(LEN * TEXSCALE) + 64;
    var c = document.createElement('canvas'); c.width = TW; c.height = TH;
    var g = c.getContext('2d');
    g.fillStyle = '#1b120b'; g.fillRect(0, 0, TW, TH);
    var R = 17, dth = Math.PI / R, Ls = 15, P = 235, r = mulberry(7);
    for (var j = 0; j < R; j++) {
      var th = -Math.PI / 2 + (j + 0.5) * dth, ct = Math.cos(th);
      var yC = (0.5 + 0.5 * Math.sin(th)) * TH;
      var rowH = 0.5 * TH * ct * dth * 1.5 + 1.2;
      var cyl = 0.12 + 0.88 * Math.pow(Math.max(0, ct), 0.85);          // baked cylinder falloff
      for (var u = -Ls + (j % 2) * Ls / 2; u < TW + Ls; u += Ls) {
        var col = skinColor(u, th, P), jit = 0.9 + r() * 0.2;
        var R0 = Math.min(255, col[0] * cyl * jit), G0 = Math.min(255, col[1] * cyl * jit), B0 = Math.min(255, col[2] * cyl * jit);
        var rx = Ls * 0.68, ry = rowH * 0.5;
        var gr = g.createRadialGradient(u - Ls * .16, yC - ry * .22, 0.5, u, yC, rx * 1.05);
        gr.addColorStop(0, 'rgb(' + Math.min(255, R0 * 1.45 + 8 | 0) + ',' + Math.min(255, G0 * 1.4 + 6 | 0) + ',' + Math.min(255, B0 * 1.35 + 4 | 0) + ')');
        gr.addColorStop(0.5, 'rgb(' + R0 + ',' + G0 + ',' + B0 + ')');
        gr.addColorStop(1, 'rgb(' + R0 * .42 + ',' + G0 * .4 + ',' + B0 * .36 + ')');
        g.fillStyle = gr;
        g.beginPath(); g.ellipse(u, yC, rx, ry, 0, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(8,4,2,.38)'; g.lineWidth = 0.7; g.stroke();
        // wet specular glint
        g.fillStyle = 'rgba(255,240,215,' + (0.12 * ct * (0.5 + r() * 0.7)) + ')';
        g.beginPath(); g.ellipse(u - Ls * .14, yC - ry * .26, Ls * .17, ry * .13, 0, 0, TAU); g.fill();
      }
    }
    // ambient occlusion at the flanks + faint oil-sheen (iridescence)
    var ao = g.createLinearGradient(0, 0, 0, TH);
    ao.addColorStop(0, 'rgba(0,0,0,.7)'); ao.addColorStop(.14, 'rgba(0,0,0,.12)'); ao.addColorStop(.5, 'rgba(0,0,0,0)');
    ao.addColorStop(.86, 'rgba(0,0,0,.12)'); ao.addColorStop(1, 'rgba(0,0,0,.7)');
    g.fillStyle = ao; g.fillRect(0, 0, TW, TH);
    var sh = g.createLinearGradient(0, 0, 0, TH);
    sh.addColorStop(0, 'rgba(70,120,255,.0)'); sh.addColorStop(.22, 'rgba(90,150,255,.10)'); sh.addColorStop(.38, 'rgba(70,255,170,.05)');
    sh.addColorStop(.62, 'rgba(70,255,170,.05)'); sh.addColorStop(.78, 'rgba(90,150,255,.10)'); sh.addColorStop(1, 'rgba(70,120,255,0)');
    g.globalCompositeOperation = 'soft-light'; g.fillStyle = sh; g.fillRect(0, 0, TW, TH); g.globalCompositeOperation = 'source-over';
    return c;
  }
  /* optional: drop a real macro photo of snake skin at assets/snake/skin.jpg (≥2048×128, tileable along X) and it is used instead */
  function tryRealSkin() {
    var im = new Image();
    im.onload = function () { if (im.naturalWidth >= 1024) { TH = im.naturalHeight; SKIN = im; } };
    im.src = 'assets/snake/skin.jpg';
  }

  /* ---------- head sprite ---------- */
  var HEAD = null, HS = 4, HL, HW;
  function catmull(pts, samples) {
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (var s = 0; s < samples; s++) {
        var t = s / samples, t2 = t * t, t3 = t2 * t;
        out.push([0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                  0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function makeHead() {
    HL = MAXW * 2.7; HW = MAXW * 1.62;
    var padX = 6, padY = 6;
    var c = document.createElement('canvas');
    c.width = Math.ceil((HL + padX * 2) * HS); c.height = Math.ceil((HW + padY * 2) * HS);
    var g = c.getContext('2d');
    g.scale(HS, HS); g.translate(padX + HL * 0.5, padY + HW * 0.5);   // origin = head centre, +x = snout
    var neckHW = widthAt(0) / HW;                                      // half-width fraction at the neck
    var prof = [[0, neckHW], [.1, .52], [.26, .9], [.4, 1], [.55, .94], [.7, .72], [.84, .5], [.94, .34], [.985, .17], [1, 0]];
    var top = prof.map(function (p) { return [(p[0] - 0.5) * HL, -p[1] * HW / 2]; });
    var bot = prof.map(function (p) { return [(p[0] - 0.5) * HL, p[1] * HW / 2]; }).reverse();
    var outline = catmull(top, 8).concat(catmull(bot, 8));
    function shape() { g.beginPath(); outline.forEach(function (p, i) { i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); }
    // base colour & lighting
    shape(); g.save(); g.clip();
    var base = g.createLinearGradient(0, -HW / 2, 0, HW / 2);
    base.addColorStop(0, '#0c0603'); base.addColorStop(.18, '#2a1b0e'); base.addColorStop(.5, '#34220f'); base.addColorStop(.82, '#2a1b0e'); base.addColorStop(1, '#0c0603');
    g.fillStyle = base; g.fillRect(-HL, -HW, HL * 2, HW * 2);
    // crown pattern: pale tan flanks, dark central stripe and spearhead
    g.fillStyle = 'rgba(112,72,30,.85)';
    [-1, 1].forEach(function (s) {
      g.beginPath(); g.ellipse(HL * 0.12, s * HW * 0.36, HL * 0.3, HW * 0.1, s * -0.06, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(HL * 0.38, s * HW * 0.2, HL * 0.18, HW * 0.06, s * -0.12, 0, TAU); g.fill();
    });
    g.fillStyle = 'rgba(14,8,4,.85)';
    g.beginPath(); g.moveTo(-HL * 0.5, 0); g.lineTo(-HL * 0.12, -HW * 0.22); g.lineTo(HL * 0.3, -HW * 0.05); g.lineTo(HL * 0.46, 0); g.lineTo(HL * 0.3, HW * 0.05); g.lineTo(-HL * 0.12, HW * 0.22); g.closePath(); g.fill();
    // post-ocular stripes
    g.strokeStyle = 'rgba(12,7,3,.82)'; g.lineWidth = HW * 0.09; g.lineCap = 'round';
    [-1, 1].forEach(function (s) { g.beginPath(); g.moveTo(HL * 0.13, s * HW * 0.3); g.quadraticCurveTo(-HL * 0.05, s * HW * 0.4, -HL * 0.24, s * HW * 0.46); g.stroke(); });
    // plates / scales (smaller & rounder than the body)
    var rr2 = mulberry(31), sz = 3.1;
    for (var y = -HW / 2; y < HW / 2; y += sz * 0.82) {
      var rowi = Math.round((y + HW / 2) / (sz * 0.82));
      for (var x = -HL * 0.5 + (rowi % 2) * sz / 2; x < HL * 0.5; x += sz) {
        var gl = g.createRadialGradient(x - sz * .15, y - sz * .2, 0, x, y, sz * .62);
        gl.addColorStop(0, 'rgba(255,240,210,' + (0.07 + rr2() * 0.06) + ')'); gl.addColorStop(.6, 'rgba(255,240,210,0)');
        gl.addColorStop(1, 'rgba(0,0,0,.4)');
        g.fillStyle = gl; g.beginPath(); g.ellipse(x, y, sz * .58, sz * .5, 0, 0, TAU); g.fill();
      }
    }
    // roundness: edge darkening + dorsal sheen
    var rad = g.createRadialGradient(HL * 0.05, 0, HW * 0.1, HL * 0.02, 0, HW * 0.62);
    rad.addColorStop(0, 'rgba(255,230,190,.1)'); rad.addColorStop(.6, 'rgba(255,230,190,0)'); rad.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = rad; g.fillRect(-HL, -HW, HL * 2, HW * 2);
    var gloss = g.createLinearGradient(-HL * .5, -HW * .5, HL * .3, HW * .1);
    gloss.addColorStop(0, 'rgba(255,255,255,0)'); gloss.addColorStop(.45, 'rgba(255,248,235,.07)'); gloss.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gloss; g.fillRect(-HL, -HW, HL * 2, HW * 2);
    g.fillStyle = 'rgba(60,32,8,.35)'; g.fillRect(-HL, -HW, HL * 2, HW * 2);
    g.restore();
    // lip line + rim
    shape(); g.lineWidth = 1.0; g.strokeStyle = 'rgba(0,0,0,.75)'; g.stroke();
    g.save(); shape(); g.clip(); g.lineWidth = 2.4; g.strokeStyle = 'rgba(170,138,84,.3)'; g.stroke(); g.restore();
    // nostrils
    g.fillStyle = '#0a0503';
    [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(HL * 0.4, s * HW * 0.09, 1.1, 0.55, s * 0.45, 0, TAU); g.fill(); });
    // heat pits (labial)
    g.fillStyle = 'rgba(8,4,2,.6)';
    [-1, 1].forEach(function (s) { for (var i = 0; i < 3; i++) { g.beginPath(); g.arc(HL * (0.3 + i * 0.065), s * HW * (0.285 - i * 0.025), 0.55, 0, TAU); g.fill(); } });
    // eyes
    var eyeX = HL * 0.12, eyeY = HW * 0.255, er = HW * 0.098;
    [-1, 1].forEach(function (s) {
      var ex = eyeX, ey = s * eyeY;
      g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.ellipse(ex, ey, er * 1.35, er * 1.2, 0, 0, TAU); g.fill();       // socket shadow
      var ir = g.createRadialGradient(ex - er * .2, ey - er * .25, er * .1, ex, ey, er);
      ir.addColorStop(0, '#f6cf6a'); ir.addColorStop(.45, '#d49424'); ir.addColorStop(.85, '#7c4a0c'); ir.addColorStop(1, '#2a1504');
      g.fillStyle = ir; g.beginPath(); g.ellipse(ex, ey, er * 1.08, er, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 0.7; g.stroke();
      g.fillStyle = '#050201'; g.beginPath(); g.ellipse(ex, ey, er * .86, er * .22, s * 0.18, 0, TAU); g.fill();         // slit pupil
      g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.arc(ex - er * .42, ey - er * .42, er * .2, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(ex + er * .38, ey + er * .4, er * .1, 0, TAU); g.fill();
      var lid = g.createLinearGradient(ex, ey - er * 1.3, ex, ey + er * 1.3);                                           // brow-scale shadow
      lid.addColorStop(0, 'rgba(0,0,0,.5)'); lid.addColorStop(.35, 'rgba(0,0,0,0)'); lid.addColorStop(1, 'rgba(0,0,0,.28)');
      g.fillStyle = lid; g.beginPath(); g.ellipse(ex, ey, er * 1.08, er, 0, 0, TAU); g.fill();
    });
    return c;
  }

  var SHADOW = null;
  function makeShadow() {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(.55, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return c;
  }
  var STREAK = null;                                               // glossy highlight streak
  function makeStreak() {
    var c = document.createElement('canvas'); c.width = 64; c.height = 32;
    var g = c.getContext('2d'), gr = g.createRadialGradient(32, 16, 0, 32, 16, 30);
    gr.addColorStop(0, 'rgba(255,248,232,.85)'); gr.addColorStop(.35, 'rgba(255,240,215,.28)'); gr.addColorStop(1, 'rgba(255,240,215,0)');
    g.setTransform(1, 0, 0, 0.5, 0, 8); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return c;
  }

  /* ---------- state ---------- */
  var P_ = { x: -9999, y: -9999, seen: false, active: false, speed: 0, lastMove: 0, lastX: 0, lastY: 0, lastT: 0, touchEnd: 0, touching: false };
  var head = { x: 0, y: 0, heading: 0, speed: 0 };
  var kick = { x: 0, y: 0 };
  var spine = [], draw = [];
  var phase = 0, amp = 0, raise = 0, raiseT = 0, energy = 0, alpha = 0, alphaT = 1, headScale = 1;
  var tongue = { t: -1, next: 1.5, dur: 0.5 };
  var strike = null, alertCool = 0, strikeCool = 0, curZone = null;
  var fx = [], t0 = performance.now(), introUntil = 0, started = false, reading = 0;
  var shakeNext = 0, shakeTarget = null, lastRustle = 0;
  var lookAngle = 0;

  function home(t) {
    var hx = COARSE ? W * 0.5 : W * 0.76, hy = COARSE ? H * 0.86 : H * 0.8;
    return { x: hx + Math.cos(t * 0.33) * W * (COARSE ? 0.28 : 0.13), y: hy + Math.sin(t * 0.52) * H * 0.05 };
  }

  function initSpine() {
    spine.length = 0; draw.length = 0;
    var sx = -LEN * 0.55, sy = H * 0.84;
    head.x = sx; head.y = sy; head.heading = -0.12; head.speed = 0;
    for (var i = 0; i < N; i++) { spine.push({ x: sx - i * STEP, y: sy + i * 0.5 }); draw.push({ x: 0, y: 0, a: 0 }); }
  }

  function setPointer(x, y, now, touch) {
    var dt = (now - P_.lastT) / 1000;
    if (P_.seen && dt > 0 && dt < 0.3) {
      var v = Math.hypot(x - P_.lastX, y - P_.lastY) / dt;
      P_.speed = lerp(P_.speed, v, 0.35);
    }
    P_.x = x; P_.y = y; P_.lastX = x; P_.lastY = y; P_.lastT = now; P_.lastMove = now;
    P_.seen = true; P_.active = true;
    if (!touch) P_.touching = false;
    checkZone(x, y, touch);
  }

  function checkZone(x, y, touch) {
    var el = document.elementFromPoint(x, y), z = el && el.closest ? el.closest(ZONES) : null;
    if (z !== curZone) {
      curZone = z;
      if (z && !REDUCED) tryStrike(x, y);
    }
  }

  function tryStrike(px, py) {
    var now = performance.now();
    if (strike || now < strikeCool || !started || now < introUntil) return;
    strikeCool = now + 3400;
    // land beside the cursor (on the snake's side) so buttons stay visible and clickable
    var dx = head.x - px, dy = head.y - py, d = Math.hypot(dx, dy) || 1, off = COARSE ? 70 : 64;
    var tx = clamp(px + dx / d * off, 20, W - 20), ty = clamp(py + dy / d * off, 20, H - 20);
    var dist = Math.hypot(tx - head.x, ty - head.y);
    var ang = Math.atan2(ty - head.y, tx - head.x);
    strike = { t: 0, ph: 0, sx: head.x, sy: head.y, tx: tx, ty: ty, ang: ang, outDur: clamp(dist / 3600, 0.16, 0.34), hit: false };
    if (AUDIO) AUDIO.strike();
  }

  function spawnImpact(x, y) {
    var cracks = [], n = 9 + (Math.random() * 4 | 0);
    for (var i = 0; i < n; i++) {
      var a = i / n * TAU + rr(-.25, .25), len = rr(46, 150), pts = [[0, 0]], px = 0, py = 0, segs = 4 + (Math.random() * 3 | 0);
      for (var s = 1; s <= segs; s++) { var aa = a + rr(-.3, .3); px += Math.cos(aa) * len / segs; py += Math.sin(aa) * len / segs; pts.push([px, py]); }
      cracks.push(pts);
    }
    fx.push({ x: x, y: y, t: 0, cracks: cracks });
    if (!REDUCED) {
      document.documentElement.classList.add('snake-impact');
      setTimeout(function () { document.documentElement.classList.remove('snake-impact'); }, 320);
    }
  }

  function shake() {
    if (REDUCED) return;
    energy = 1;
    raiseT = 1;
    if (AUDIO) AUDIO.shake();
  }

  /* ---------- update ---------- */
  function update(dt, now) {
    var tsec = (now - t0) / 1000;
    var inIntro = now < introUntil;

    // pointer freshness
    var ptrLive = P_.seen && (COARSE ? (P_.touching || now - P_.touchEnd < 2600) : true);
    var tx, ty, standoff, vmax;
    if (inIntro || !ptrLive) {
      var h = home(tsec); tx = h.x; ty = h.y; standoff = 0; vmax = inIntro ? Math.max(520, W * 0.5) : 110;
    } else {
      tx = P_.x; ty = P_.y; standoff = COARSE ? 100 : 130; vmax = Math.max(820, W * 0.6);
    }
    var activeTarget = ptrLive && !inIntro;

    // ---- strike state machine ----
    var sx = head.x, sy = head.y;
    if (strike) {
      strike.t += dt;
      var T = strike.t, wind = 0.15, out = strike.outDur, hold = 0.22, back = 1.0;
      var ca = Math.cos(strike.ang), sa = Math.sin(strike.ang);
      if (T < wind) {                                         // coil back
        var k = easeOut(T / wind);
        head.x = strike.sx - ca * 30 * k; head.y = strike.sy - sa * 30 * k; raiseT = 1; headScale = 1 + 0.12 * k;
      } else if (T < wind + out) {                            // lunge
        var k2 = easeOut((T - wind) / out), bx = strike.sx - ca * 30, by = strike.sy - sa * 30;
        head.x = lerp(bx, strike.tx, k2); head.y = lerp(by, strike.ty, k2); raiseT = 1;
        headScale = 1.12 + 0.3 * k2;
      } else if (T < wind + out + hold) {                     // contact
        if (!strike.hit) { strike.hit = true; spawnImpact(strike.tx, strike.ty); }
        head.x = strike.tx + (Math.random() - .5) * 1.6; head.y = strike.ty + (Math.random() - .5) * 1.6;
        headScale = 1.42; raiseT = 1;
      } else if (T < wind + out + hold + back) {              // recovery
        var k3 = easeInOut((T - wind - out - hold) / back);
        head.x = lerp(strike.tx, strike.sx, k3); head.y = lerp(strike.ty, strike.sy, k3);
        headScale = lerp(1.42, 1, k3); raiseT = 1 - k3;
      } else { strike = null; head.speed = 0; headScale = 1; raiseT = 0; }
      head.heading = strike ? strike.ang : head.heading;
      amp = lerp(amp, 0, dt * 6);
    } else {
      // ---- steering ----
      var dx = tx - head.x, dy = ty - head.y, d = Math.hypot(dx, dy);
      var desired = Math.atan2(dy, dx);
      var turn = (COARSE ? 3.8 : 4.6) * (0.5 + Math.min(1, head.speed / 240));
      var diff = wrap(desired - head.heading);
      if (d > 2) head.heading += clamp(diff, -turn * dt, turn * dt);
      var gap = d - standoff;
      var vDes = gap > 0 ? Math.min(vmax, gap * (activeTarget ? 2.7 : 0.8)) : 0;
      vDes *= Math.max(0.12, Math.cos(Math.min(Math.abs(diff), 1.4)));
      head.speed += (vDes - head.speed) * Math.min(1, dt * (vDes > head.speed ? 3.6 : 5.2));
      head.x += Math.cos(head.heading) * head.speed * dt + kick.x * dt;
      head.y += Math.sin(head.heading) * head.speed * dt + kick.y * dt;
      kick.x *= Math.exp(-dt * 6); kick.y *= Math.exp(-dt * 6);

      // keep it mostly on screen after the intro
      if (!inIntro) {
        var m = MAXW * 1.5;
        head.x = clamp(head.x, m, W - m); head.y = clamp(head.y, m, H - m);
      }

      // ---- alert / recoil when the pointer comes right at the head ----
      if (!inIntro && activeTarget && now > alertCool && P_.speed > 220) {
        var pd = Math.hypot(P_.x - head.x, P_.y - head.y);
        if (pd < MAXW * 3.2) {
          var ax = head.x - P_.x, ay = head.y - P_.y, al = Math.hypot(ax, ay) || 1;
          kick.x = ax / al * 700; kick.y = ay / al * 700; raiseT = 1; alertCool = now + 2400;
          tongue.t = 0; tongue.dur = 0.35; tongue.next = 0.8;
          if (AUDIO) AUDIO.hiss(0.7);
        }
      }

      // ---- shake reaction: thrash the head around ----
      if (energy > 0.02) {
        if (now > shakeNext) {
          shakeNext = now + rr(110, 210);
          shakeTarget = { x: clamp(head.x + rr(-190, 190), MAXW * 2, W - MAXW * 2), y: clamp(head.y + rr(-150, 150), MAXW * 2, H - MAXW * 2) };
        }
        var sdx = shakeTarget.x - head.x, sdy = shakeTarget.y - head.y;
        head.heading += wrap(Math.atan2(sdy, sdx) - head.heading) * Math.min(1, dt * 14);
        head.x += sdx * Math.min(1, dt * 7) * energy; head.y += sdy * Math.min(1, dt * 7) * energy;
        head.speed = Math.max(head.speed, 480 * energy);
        energy *= Math.exp(-dt * 0.95);
        raiseT = Math.max(raiseT, 0.9 * energy + 0.1);
      } else if (!strike && raise > 0.02 && raiseT >= 0.9 && now > alertCool - 1500) { raiseT = 0; }

      // slowly bring the head back down after alert
      if (raiseT > 0 && energy < 0.02 && !strike) raiseT = Math.max(0, raiseT - dt * 0.9);

      // ---- slither: lateral undulation travelling down the body ----
      var spN = Math.min(1, head.speed / 280);
      var wl = MAXW * 9;
      phase += (head.speed * dt / wl) * TAU * (1 + energy * 1.4) + dt * (0.8 + energy * 14);
      var ampT = (0.15 + 0.5 * spN) * MAXW + energy * MAXW * 1.1;
      amp = lerp(amp, ampT, Math.min(1, dt * 4));
      headScale = lerp(headScale, 1, Math.min(1, dt * 6));
    }
    raise = lerp(raise, raiseT, Math.min(1, dt * (raiseT > raise ? 9 : 3.2)));

    // ---- spine: head wiggle then follow-the-leader with a bend limit ----
    var perpx = -Math.sin(head.heading), perpy = Math.cos(head.heading);
    var wob = Math.sin(phase) * amp;
    spine[0].x = head.x + perpx * wob; spine[0].y = head.y + perpy * wob;
    var maxBend = 0.17, prevA = head.heading + Math.PI;
    for (var i = 1; i < N; i++) {
      var p = spine[i], q = spine[i - 1];
      var a = Math.atan2(p.y - q.y, p.x - q.x), df = wrap(a - prevA);
      a = prevA + clamp(df, -maxBend, maxBend);
      p.x = q.x + Math.cos(a) * STEP; p.y = q.y + Math.sin(a) * STEP; prevA = a;
    }

    // ---- tongue ----
    if (!strike) {
      tongue.next -= dt;
      if (tongue.t < 0 && tongue.next <= 0 && !inIntro) { tongue.t = 0; tongue.dur = rr(0.38, 0.6); tongue.next = rr(1.6, 4.2); if (head.speed < 60 && AUDIO) AUDIO.flick(); }
    }
    if (tongue.t >= 0) { tongue.t += dt; if (tongue.t > tongue.dur) tongue.t = -1; }

    // ---- rustle while travelling ----
    if (head.speed > 180 && now - lastRustle > 1400 && AUDIO && !inIntro) { lastRustle = now; AUDIO.rustle(head.speed / 800); }

    // ---- fade away from text while reading ----
    if (ptrLive && !strike) {
      var still = now - P_.lastMove > 650;
      if (still && !COARSE) {
        var e2 = document.elementFromPoint(P_.x, P_.y);
        reading = e2 && e2.closest && e2.closest(TEXTY) ? 1 : 0;
      } else if (!still) reading = 0;
    } else reading = 0;
    alphaT = reading ? 0.28 : (!ptrLive ? (COARSE ? 1 : 0.8) : 1);
    alpha = lerp(alpha, alphaT, Math.min(1, dt * 4));

    for (var f = fx.length - 1; f >= 0; f--) { fx[f].t += dt; if (fx[f].t > 1.1) fx.splice(f, 1); }
  }

  /* ---------- render ---------- */
  function render(now) {
    var g = ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.globalAlpha = alpha;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    var tsec = (now - t0) / 1000;

    // smooth drawing points (+ tiny idle sway so the body is never frozen)
    var sway = 1.4 + raise * 0.5;
    for (var i = 0; i < N; i++) {
      var a0 = spine[Math.max(0, i - 1)], a1 = spine[Math.min(N - 1, i + 1)];
      var ang = Math.atan2(a1.y - a0.y, a1.x - a0.x);
      var sw = REDUCED ? 0 : Math.sin(tsec * 1.25 - i * 0.14) * sway * Math.min(1, i / 14);
      var d = draw[i]; d.a = ang;
      d.x = spine[i].x - Math.sin(ang) * sw; d.y = spine[i].y + Math.cos(ang) * sw;
    }
    var tex = SKIN, TW = tex.width, S = DPR;

    // soft contact shadow — grows & drifts away from the body when the head is lifted
    var shOff = 7 + raise * 18;
    for (var s = N - 1; s >= 0; s -= 1) {
      var t = s / N, w = widthAt(t), lift = s < 18 ? raise * (1 - s / 18) : 0, off = 7 + lift * 20;
      g.globalAlpha = alpha * (0.2 - 0.05 * lift);
      var sz = (w * 1.55 + 6);
      g.drawImage(SHADOW, (draw[s].x + off * 0.55 - sz / 2) * S, (draw[s].y + off - sz / 2) * S, sz * S, sz * S);
    }
    g.globalAlpha = alpha;

    // body slices tail → head
    var ls = 0.55 * Math.cos(-0.9), lsy = 0.55 * Math.sin(-0.9);        // light dir (from upper-left)
    var lx = -0.62, ly = -0.78;
    for (var k = N - 2; k >= 0; k--) {
      var p = draw[k], q = draw[k + 1];
      var mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, an = Math.atan2(p.y - q.y, p.x - q.x);
      var tt = k / N, ww = widthAt(tt) * (k < 16 ? 1 + raise * 0.14 * (1 - k / 16) : 1);
      var cs = Math.cos(an) * S, sn = Math.sin(an) * S;
      g.setTransform(cs, sn, -sn, cs, mx * S, my * S);
      var sxp = (tt * LEN) * TEXSCALE, sw = STEP * TEXSCALE + 2;
      if (sxp + sw > TW) sxp = TW - sw;
      g.drawImage(tex, sxp, 0, sw, TH, -STEP / 2 - 1.6, -ww / 2, STEP + 3.2, ww);
    }
    // directional lighting: soft highlight band on the lit side, shade on the other
    for (var m = N - 2; m >= 0; m -= 1) {
      var pp = draw[m], qq = draw[m + 1];
      var an2 = Math.atan2(pp.y - qq.y, pp.x - qq.x), nx = -Math.sin(an2), ny = Math.cos(an2);
      var dl = nx * lx + ny * ly;                                          // −1..1: which side faces the light
      var w2 = widthAt(m / N), c2 = Math.cos(an2) * S, s2 = Math.sin(an2) * S;
      var mx2 = (pp.x + qq.x) / 2 + nx * dl * w2 * 0.22, my2 = (pp.y + qq.y) / 2 + ny * dl * w2 * 0.22;
      g.setTransform(c2, s2, -s2, c2, mx2 * S, my2 * S);
      g.globalAlpha = alpha * 0.2;
      g.drawImage(STREAK, -STEP * 1.2, -w2 * 0.16, STEP * 2.4, w2 * 0.32);
    }
    g.globalAlpha = alpha;

    // head
    var hp = draw[0], hn = draw[3];
    var neckAng = Math.atan2(hp.y - hn.y, hp.x - hn.x), ha = neckAng;
    if (P_.seen && head.speed < 140 && !strike) {                               // settle: look at the cursor
      var want = Math.atan2(P_.y - hp.y, P_.x - hp.x);
      lookAngle = lerp(lookAngle, wrap(want - neckAng), 0.04);
      ha = neckAng + clamp(lookAngle, -0.5, 0.5);
    } else lookAngle = lerp(lookAngle, 0, 0.1);
    var hs = (headScale + raise * 0.14);
    // head shadow
    g.setTransform(1, 0, 0, 1, 0, 0);
    var hoff = 8 + raise * 26 + (strike ? 6 : 0);
    g.globalAlpha = alpha * (0.34 - 0.1 * raise);
    var hsz = HW * 1.7 * hs;
    g.drawImage(SHADOW, (hp.x + hoff * 0.55 - hsz) * S, (hp.y + hoff - hsz * 0.8) * S, hsz * 2 * S, hsz * 1.6 * S);
    g.globalAlpha = alpha;
    var hc = Math.cos(ha) * S * hs, hsn = Math.sin(ha) * S * hs;
    var cx = hp.x + Math.cos(ha) * HL * 0.2, cy = hp.y + Math.sin(ha) * HL * 0.2;
    // tongue (drawn under the head)
    if (tongue.t >= 0 && !REDUCED) {
      var tp = tongue.t / tongue.dur, ext = Math.sin(Math.min(1, tp) * Math.PI) * HL * 0.62;
      var snx = hp.x + Math.cos(ha) * HL * 0.7 * hs, sny = hp.y + Math.sin(ha) * HL * 0.7 * hs;
      var wob2 = Math.sin(tp * 38) * 0.18, fa = ha + wob2;
      var ex = snx + Math.cos(fa) * ext, ey = sny + Math.sin(fa) * ext, fork = ext * 0.32;
      g.setTransform(S, 0, 0, S, 0, 0);
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = '#8a1a2a'; g.lineWidth = Math.max(1.4, MAXW * 0.08);
      g.beginPath(); g.moveTo(snx, sny); g.lineTo(ex, ey); g.stroke();
      g.lineWidth = Math.max(0.8, MAXW * 0.045); g.strokeStyle = '#b3253a';
      [-1, 1].forEach(function (sg) { g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + Math.cos(fa + sg * 0.5) * fork, ey + Math.sin(fa + sg * 0.5) * fork); g.stroke(); });
    }
    g.setTransform(hc, hsn, -hsn, hc, cx * S, cy * S);
    g.drawImage(HEAD, -(HL * 0.5 + 6), -(HW * 0.5 + 6), HL + 12, HW + 12);

    // impact FX
    g.setTransform(S, 0, 0, S, 0, 0);
    for (var f = 0; f < fx.length; f++) {
      var e = fx[f], et = e.t, fade = 1 - smooth(et / 1.05);
      g.globalAlpha = 1;
      if (et < 0.3) {
        var fl = g.createRadialGradient(e.x, e.y, 0, e.x, e.y, 150 * easeOut(et / 0.3) + 20);
        fl.addColorStop(0, 'rgba(255,236,190,' + 0.28 * (1 - et / 0.3) + ')'); fl.addColorStop(1, 'rgba(255,236,190,0)');
        g.fillStyle = fl; g.fillRect(e.x - 190, e.y - 190, 380, 380);
      }
      [0, 0.09].forEach(function (dl, ri) {
        var rt = (et - dl) / 0.7; if (rt < 0 || rt > 1) return;
        g.strokeStyle = 'rgba(240,226,196,' + (0.34 * (1 - rt) * (ri ? 0.6 : 1)) + ')'; g.lineWidth = 1.4 - rt;
        g.beginPath(); g.arc(e.x, e.y, 10 + easeOut(rt) * (ri ? 120 : 175), 0, TAU); g.stroke();
      });
      g.lineCap = 'round'; g.lineJoin = 'round';
      var grow = easeOut(Math.min(1, et / 0.16));
      e.cracks.forEach(function (c) {
        var upto = Math.max(1, Math.floor(c.length * grow));
        g.beginPath(); g.moveTo(e.x + c[0][0], e.y + c[0][1]);
        for (var i = 1; i < upto; i++) g.lineTo(e.x + c[i][0] * grow, e.y + c[i][1] * grow);
        g.strokeStyle = 'rgba(200,169,110,' + 0.22 * fade + ')'; g.lineWidth = 3; g.stroke();
        g.strokeStyle = 'rgba(255,255,255,' + 0.6 * fade + ')'; g.lineWidth = 0.9; g.stroke();
      });
    }
    g.globalAlpha = 1;
  }

  /* ---------- loop & adaptive quality ---------- */
  var last = 0, ema = 8, slow = 0, raf = 0;
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    var now = performance.now();
    var dt = last ? Math.min(0.033, (now - last) / 1000) : 0.016; last = now;
    var c0 = performance.now();
    update(dt, now); render(now);
    var cost = performance.now() - c0; ema = ema * 0.95 + cost * 0.05;
    if (ema > 11 && qual > 0.6) { if (++slow > 90) { qual = Math.max(0.6, qual - 0.2); slow = 0; resize(); } } else slow = 0;
  }

  /* ---------- UI (mute + motion permission) ---------- */
  var ui = document.createElement('div');
  ui.className = 'snake-ui';
  ui.innerHTML =
    '<button type="button" id="snake-sound" class="snake-btn" aria-label="Mute snake sounds" aria-pressed="false" title="Sound">' +
      '<svg class="ic-on" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>' +
      '<svg class="ic-off" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>' +
    '</button>' +
    '<button type="button" id="snake-motion" class="snake-btn snake-motion" hidden aria-label="Enable shake interaction" title="Enable shake">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="3" width="8" height="18" rx="2"/><path d="M3 9v6M5.5 7v10M21 9v6M18.5 7v10"/></svg>' +
      '<span>Shake</span></button>';
  document.body.appendChild(ui);
  var btnSound = ui.querySelector('#snake-sound'), btnMotion = ui.querySelector('#snake-motion');
  function syncSound() {
    var m = AUDIO ? AUDIO.muted : true;
    btnSound.setAttribute('aria-pressed', m ? 'true' : 'false');
    btnSound.setAttribute('aria-label', m ? 'Unmute snake sounds' : 'Mute snake sounds');
    btnSound.classList.toggle('is-muted', m);
  }
  btnSound.addEventListener('click', function () { if (AUDIO) { AUDIO.unlock(); AUDIO.toggle(); syncSound(); } });
  syncSound();

  /* ---------- motion / shake (permission respected) ---------- */
  var motionOn = false, lastShake = 0, hits = [];
  function onMotion(e) {
    var a = e.acceleration && e.acceleration.x != null ? e.acceleration : null, mag;
    if (a) mag = Math.sqrt((a.x || 0) * (a.x || 0) + (a.y || 0) * (a.y || 0) + (a.z || 0) * (a.z || 0));
    else {
      var g = e.accelerationIncludingGravity; if (!g) return;
      mag = Math.abs(Math.sqrt((g.x || 0) * (g.x || 0) + (g.y || 0) * (g.y || 0) + (g.z || 0) * (g.z || 0)) - 9.81);
    }
    var now = performance.now();
    if (mag > 13) {
      hits = hits.filter(function (h) { return now - h < 700; }); hits.push(now);
      if (hits.length >= 2 && now - lastShake > 1300) { lastShake = now; hits = []; shake(); }
    }
  }
  function listenMotion() { if (motionOn) return; motionOn = true; addEventListener('devicemotion', onMotion, { passive: true }); btnMotion.hidden = true; }
  function setupMotion() {
    if (REDUCED || !COARSE || !('DeviceMotionEvent' in window)) return;
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      // iOS: needs an explicit tap — never asked automatically
      btnMotion.hidden = false;
      btnMotion.addEventListener('click', function () {
        DeviceMotionEvent.requestPermission().then(function (r) {
          if (r === 'granted') { listenMotion(); if (AUDIO) AUDIO.unlock(); } else btnMotion.hidden = true;
        }).catch(function () { btnMotion.hidden = true; });
      });
    } else if (COARSE) {
      listenMotion();                                          // Android & others: no prompt needed
    }
  }

  /* ---------- input ---------- */
  function bindInput() {
    addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; setPointer(e.clientX, e.clientY, performance.now(), false); }, { passive: true });
    document.addEventListener('mouseleave', function () { P_.active = false; });
    function touch(e) {
      var t = e.touches[0]; if (!t) return;
      P_.touching = true; setPointer(t.clientX, t.clientY, performance.now(), true);
    }
    addEventListener('touchstart', touch, { passive: true });
    // every tap: the snake lunges to that spot with a sound
    addEventListener('touchstart', function (e) {
      var t = e.touches[0]; if (!t || REDUCED) return;
      if (AUDIO) AUDIO.unlock();
      strikeCool = 0; tryStrike(t.clientX, t.clientY);
    }, { passive: true });
    // every scroll: the snake runs out somewhere on screen and comes back
    var scrollTick = 0;
    addEventListener('scroll', function () {
      var now = performance.now();
      if (REDUCED || !started || strike || now - scrollTick < 1500) return;
      scrollTick = now; strikeCool = 0;
      tryStrike(rr(W * 0.12, W * 0.88), rr(H * 0.2, H * 0.8));
    }, { passive: true });
    addEventListener('touchmove', touch, { passive: true });
    addEventListener('touchend', function () { P_.touching = false; P_.touchEnd = performance.now(); curZone = null; }, { passive: true });
    addEventListener('touchcancel', function () { P_.touching = false; P_.touchEnd = performance.now(); }, { passive: true });
    addEventListener('resize', function () { var ol = LEN; sizeSnake(); resize(); if (Math.abs(ol - LEN) > 8) { rebuild(); } }, { passive: true });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf && !REDUCED) { last = 0; raf = requestAnimationFrame(frame); } });
  }

  function rebuild() { SKIN = makeSkin(); HEAD = makeHead(); var hx = head.x, hy = head.y; initSpine(); head.x = clamp(hx, 0, W); head.y = clamp(hy, 0, H); for (var i = 0; i < N; i++) { spine[i].x = head.x - i * STEP; spine[i].y = head.y; } }

  /* ---------- static pose for prefers-reduced-motion ---------- */
  function staticPose() {
    var bx = W - Math.min(W * 0.1, 60), by = H - Math.min(120, H * 0.14);
    for (var i = 0; i < N; i++) {
      var tt = i / N;
      spine[i].x = bx - tt * LEN * 0.95; spine[i].y = by + Math.sin(tt * 9) * MAXW * 1.8;
    }
    head.x = spine[0].x; head.y = spine[0].y; head.heading = Math.PI; alpha = 0.9; alphaT = 0.9; raise = 0;
    render(performance.now());
  }

  /* ---------- boot ---------- */
  function boot() {
    try { boot2(); } catch (err) { console.error('snake boot failed', err); }
  }
  function boot2() {
    sizeSnake(); resize(); SKIN = makeSkin(); HEAD = makeHead(); SHADOW = makeShadow(); STREAK = makeStreak();
    initSpine(); bindInput(); setupMotion(); tryRealSkin();
    if (REDUCED) { staticPose(); addEventListener('resize', function () { staticPose(); }); return; }
    var go = function () {
      if (started) return; started = true;
      introUntil = performance.now() + 3600; t0 = performance.now();
      if (AUDIO) { AUDIO.attempt(); AUDIO.intro(); }
    };
    // begin when the page's own loader finishes (or after 2.4s at most)
    var ld = document.getElementById('loader'), waited = 0;
    (function wait() { if (!ld || ld.classList.contains('hidden') || (waited += 100) > 2400) go(); else setTimeout(wait, 100); })();
    raf = requestAnimationFrame(frame);
  }

  window.__snake = {                                          // small hooks used for QA
    strikeAt: function (x, y) { P_.seen = true; strikeCool = 0; started = true; introUntil = 0; tryStrike(x, y); },
    shake: shake,
    state: function () { return { head: { x: head.x, y: head.y, speed: head.speed }, strike: !!strike, energy: energy, raise: raise, alpha: alpha, ema: ema, n: N, len: LEN }; }
  };

  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();
