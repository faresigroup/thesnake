/* Cinematic showreel: three framed panels, slow Ken-Burns, auto-cycles only while visible. */
(function () {
  'use strict';
  var stage = document.querySelector('.show-stage'); if (!stage) return;
  var panels = [].slice.call(stage.querySelectorAll('.show-panel'));
  if (!panels.length || !panels[0].querySelectorAll('img').length) return;
  var bg = stage.querySelector('.show-bg'), hud = stage.querySelector('[data-tc]'), sc = stage.querySelector('[data-scene]');
  var dots = [].slice.call(document.querySelectorAll('.show-dots button'));
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var scenes = panels[0].querySelectorAll('img').length, cur = 0, timer = 0, t0 = Date.now(), tcRaf = 0;
  function show(n) {
    cur = (n + scenes) % scenes;
    panels.forEach(function (p, i) {
      var imgs = p.querySelectorAll('img');
      imgs.forEach(function (im, k) {
        var on = k === cur;
        if (on) { im.style.setProperty('--kx', (Math.random() * 3 - 1.5).toFixed(1) + '%'); im.style.setProperty('--ky', (Math.random() * 3 - 1.5).toFixed(1) + '%'); im.loading = 'eager'; }
        setTimeout(function () { im.classList.toggle('on', on); }, i * 260);
      });
    });
    var mid = panels[Math.min(1, panels.length - 1)].querySelectorAll('img')[cur];
    if (mid && bg) bg.style.backgroundImage = 'url("' + (mid.currentSrc || mid.src) + '")';
    dots.forEach(function (d, i) { d.classList.toggle('on', i === cur); d.setAttribute('aria-current', i === cur ? 'true' : 'false'); });
    if (sc) sc.textContent = String(cur + 1).padStart(2, '0') + ' / ' + String(scenes).padStart(2, '0');
  }
  function play() { if (reduce || timer) return; timer = setInterval(function () { show(cur + 1); }, 5200); tick(); }
  function stop() { clearInterval(timer); timer = 0; cancelAnimationFrame(tcRaf); }
  function tick() {
    var s = (Date.now() - t0) / 1000, f = Math.floor((s % 1) * 24);
    var p = function (n) { return String(n).padStart(2, '0'); };
    if (hud) hud.textContent = '00:' + p(Math.floor(s / 60) % 60) + ':' + p(Math.floor(s) % 60) + ':' + p(f);
    tcRaf = requestAnimationFrame(tick);
  }
  dots.forEach(function (d, i) { d.addEventListener('click', function () { show(i); if (timer) { stop(); play(); } }); });
  // the mid-panel's first image decides the first backdrop
  show(0);
  new IntersectionObserver(function (e) { e[0].isIntersecting ? play() : stop(); }, { threshold: 0.25 }).observe(stage);
})();
