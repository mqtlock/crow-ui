/* CrowControl — Christmas theme: pixel snow, warm hanging lights, Last Christmas player */
(function () {
  'use strict';
  if (window.__ccxInit) return;
  window.__ccxInit = true;

  var THEME_KEY = 'ccx_xmas_theme_off';
  var STOP_KEY = 'ccx_xmas_music_stopped';
  var VOL_KEY = 'ccx_xmas_volume';
  // Always animate the snow (do not disable it when Windows/RDP reports reduced motion)
  var reduced = false;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var themeOff = false;
    try { themeOff = localStorage.getItem(THEME_KEY) === '1'; } catch (e) {}
    document.body.classList.add('ccx-on');
    document.body.classList.toggle('ccx-theme-off', themeOff);

    /* ── Pixel snow ───────────────────────────────────────────────────────── */
    var canvas = document.createElement('canvas');
    canvas.id = 'ccx-snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    var flakes = [];
    var W = 0, H = 0;
    var DPR = 1;
    var lastTs = 0;
    var snowRunning = false;

    function makeFlake(initial) {
      var roll = Math.random();
      var sz = roll < 0.58 ? 2 : (roll < 0.92 ? 3 : 5);
      return {
        x: Math.random() * W,
        y: initial ? Math.random() * H : -sz - Math.random() * 30,
        sz: sz,
        vy: 0.8 + Math.random() * 1.7 + (sz === 5 ? 0.45 : 0),
        drift: 0.3 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        o: 0.35 + Math.random() * 0.6,
        blue: Math.random() < 0.22
      };
    }

    function resizeSnow() {
      W = window.innerWidth || 1280;
      H = window.innerHeight || 720;
      DPR = 1;
      canvas.width = W;
      canvas.height = H;
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.imageSmoothingEnabled = false;
      var count = Math.max(55, Math.min(190, Math.floor((W * H) / 10500)));
      flakes = [];
      for (var i = 0; i < count; i++) flakes.push(makeFlake(true));
    }

    function drawFlake(f) {
      var x = Math.round(f.x);
      var y = Math.round(f.y);
      ctx.fillStyle = f.blue
        ? 'rgba(210, 226, 255, ' + f.o.toFixed(2) + ')'
        : 'rgba(255, 255, 255, ' + f.o.toFixed(2) + ')';
      if (f.sz >= 5) {
        // 3x3 pixel snowflake made of 2px blocks
        ctx.fillRect(x, y, 2, 2);
        ctx.fillRect(x - 3, y, 2, 2);
        ctx.fillRect(x + 3, y, 2, 2);
        ctx.fillRect(x, y - 3, 2, 2);
        ctx.fillRect(x, y + 3, 2, 2);
      } else {
        ctx.fillRect(x, y, f.sz, f.sz);
      }
    }

    function drawStaticSnow() {
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < flakes.length; i++) drawFlake(flakes[i]);
    }

    function drawSnow(ts) {
      if (!snowRunning) return;
      if (!lastTs) lastTs = ts;
      var dt = Math.min(50, ts - lastTs);
      if (dt < 12) { requestAnimationFrame(drawSnow); return; }
      lastTs = ts;
      var k = dt / 16.667;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.vy * k;
        f.phase += 0.02 * k;
        f.x += Math.sin(f.phase) * f.drift * k;
        if (f.y > H + 6) { f.y = -f.sz - Math.random() * 24; f.x = Math.random() * W; }
        if (f.x < -8) f.x = W + 8; else if (f.x > W + 8) f.x = -8;
        drawFlake(f);
      }
      requestAnimationFrame(drawSnow);
    }

    function startSnow() {
      if (snowRunning || reduced || themeOff) return;
      snowRunning = true;
      lastTs = 0;
      requestAnimationFrame(drawSnow);
    }
    function stopSnow() {
      snowRunning = false;
      ctx.clearRect(0, 0, W, H);
    }

    resizeSnow();
    if (reduced) drawStaticSnow(); else startSnow();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopSnow();
      else if (!themeOff) { if (reduced) drawStaticSnow(); else startSnow(); }
    });
    window.addEventListener('resize', function () {
      resizeSnow();
      if (reduced && !themeOff) drawStaticSnow();
    }, { passive: true });

    /* ── Hanging lights (warm, minimal, site palette) ─────────────────────── */
    var lights = document.createElement('div');
    lights.id = 'ccx-lights';
    lights.setAttribute('aria-hidden', 'true');
    document.body.appendChild(lights);
    var PALETTE = ['#f2dfba', '#cf4a3e', '#e0a45a', '#f2dfba', '#b33a31', '#e0a45a'];
    var SVG_NS = 'http://www.w3.org/2000/svg';

    function buildLights() {
      lights.innerHTML = '';
      var w = window.innerWidth || 1280;
      var h = w < 640 ? 34 : 42;
      var n = Math.max(8, Math.min(28, Math.round(w / 58)));
      var svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      var ctrlY = h * 1.85;
      var path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', 'M -12 3 Q ' + (w / 2).toFixed(1) + ' ' + ctrlY.toFixed(1) + ' ' + (w + 12) + ' 3');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'rgba(241,238,231,0.26)');
      path.setAttribute('stroke-width', '1.2');
      svg.appendChild(path);
      lights.appendChild(svg);

      for (var i = 0; i < n; i++) {
        var t = (i + 0.5) / n;
        var x = (1 - t) * (1 - t) * (-12) + 2 * (1 - t) * t * (w / 2) + t * t * (w + 12);
        var y = (1 - t) * (1 - t) * 3 + 2 * (1 - t) * t * ctrlY + t * t * 3;
        var bulb = document.createElement('div');
        bulb.className = 'ccx-bulb';
        bulb.style.left = x.toFixed(1) + 'px';
        bulb.style.top = (y + 5).toFixed(1) + 'px';
        bulb.style.setProperty('--ccx-c', PALETTE[i % PALETTE.length]);
        bulb.style.animationDelay = (-(i % 6) * 0.7).toFixed(2) + 's, ' + (-(i % 4) * 0.85).toFixed(2) + 's';
        lights.appendChild(bulb);
      }
    }
    buildLights();
    var _rzTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(_rzTimer);
      _rzTimer = setTimeout(buildLights, 150);
    }, { passive: true });

    /* ── Music player (Last Christmas — Wham!) ────────────────────────────── */
    var SVG = {
      play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
      pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="0.6" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="0.6" fill="currentColor"/></svg>',
      stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor"/></svg>',
      note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
      vol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>',
      snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/><path d="M12 6.5L9.8 4.5M12 6.5l2.2-2M12 17.5l-2.2 2M12 17.5l2.2 2M6.5 12l-2-2.2M6.5 12l-2 2.2M17.5 12l2-2.2M17.5 12l2 2.2"/></svg>'
    };

    // Use a real <audio> element attached to the DOM (muted autoplay is much more reliable this way)
    var audio = document.createElement('audio');
    audio.id = 'ccx-audio';
    audio.src = 'last_christmas.mp3?v=1';
    audio.loop = true;
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.style.display = 'none';
    document.body.appendChild(audio);
    var vol = 0.45;
    try {
      var savedVol = parseFloat(localStorage.getItem(VOL_KEY));
      if (!isNaN(savedVol) && savedVol >= 0 && savedVol <= 1) vol = savedVol;
    } catch (e) {}
    audio.volume = vol;

    var stoppedByUser = false;
    try { stoppedByUser = localStorage.getItem(STOP_KEY) === '1'; } catch (e) {}
    var autoplayPending = !stoppedByUser;

    var player = document.createElement('div');
    player.id = 'ccx-player';
    player.setAttribute('role', 'group');
    player.setAttribute('aria-label', 'Christmas music player');
    player.innerHTML =
      '<span class="ccx-stripe" aria-hidden="true"></span>' +
      '<span class="ccx-ico" aria-hidden="true">' + SVG.note + '</span>' +
      '<span class="ccx-meta"><span class="ccx-kicker">Now Playing</span><span class="ccx-track">Last Christmas <span class="ccx-artist">— Wham!</span></span></span>' +
      '<span class="ccx-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
      '<span class="ccx-controls">' +
        '<button type="button" id="ccx-play" title="Play / Pause" aria-label="Play or pause music">' + SVG.play + '</button>' +
        '<button type="button" id="ccx-stop" title="Stop music" aria-label="Stop music">' + SVG.stop + '</button>' +
        '<span class="ccx-vol-wrap" aria-hidden="true">' + SVG.vol + '<input type="range" id="ccx-vol" min="0" max="100" step="1" title="Volume" aria-label="Music volume"></span>' +
        '<button type="button" id="ccx-theme" title="Toggle Christmas lights and snow" aria-label="Toggle Christmas lights and snow">' + SVG.snow + '</button>' +
      '</span>';
    document.body.appendChild(player);

    var playBtn = document.getElementById('ccx-play');
    var stopBtn = document.getElementById('ccx-stop');
    var volEl = document.getElementById('ccx-vol');
    var themeBtn = document.getElementById('ccx-theme');

    function paintVolume() {
      var pct = Math.round(vol * 100);
      volEl.value = String(pct);
      volEl.style.setProperty('--p', pct + '%');
    }
    paintVolume();

    function syncUI() {
      var playing = !audio.paused && !audio.ended;
      playBtn.innerHTML = playing ? SVG.pause : SVG.play;
      playBtn.title = playing ? 'Pause music' : 'Play music';
      playBtn.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
      player.classList.toggle('ccx-playing', playing);
      player.classList.toggle('ccx-muted', playing && audio.muted);
      themeBtn.style.opacity = themeOff ? '0.45' : '1';
      themeBtn.title = themeOff ? 'Enable Christmas lights and snow' : 'Disable Christmas lights and snow';
    }

    var _mutedRetryDelays = [80, 300, 700, 1200, 2000, 3500];
    var _mutedRetryTimer = null;

    function _unmuteAfterMutedStart() {
      setTimeout(function () {
        if (!stoppedByUser && !audio.paused && audio.muted) {
          audio.muted = false;
          syncUI();
          // If the browser paused playback when unmuting, keep playing muted until first click/tap
          setTimeout(function () {
            if (!stoppedByUser && audio.paused) {
              audio.muted = true;
              try { var p3 = audio.play(); if (p3 && p3.catch) p3.catch(function () {}); } catch (e) {}
              syncUI();
            }
          }, 220);
        }
      }, 120);
    }

    function _startMutedFallback(idx) {
      if (stoppedByUser) { syncUI(); return; }
      audio.muted = true;
      var p2;
      try { p2 = audio.play(); } catch (e) { p2 = null; }
      if (p2 && p2.then) {
        p2.then(function () {
          _unmuteAfterMutedStart();
        }).catch(function () {
          if (!stoppedByUser && idx + 1 < _mutedRetryDelays.length) {
            clearTimeout(_mutedRetryTimer);
            _mutedRetryTimer = setTimeout(function () { _startMutedFallback(idx + 1); }, _mutedRetryDelays[idx]);
          }
        });
      }
      syncUI();
    }

    function tryPlay() {
      if (stoppedByUser) { syncUI(); return; }
      clearTimeout(_mutedRetryTimer);
      audio.muted = false;
      var p = audio.play();
      if (p && p.catch) {
        p.catch(function () {
          // Browser blocked audible autoplay: start muted (always allowed by autoplay policies),
          // then auto-unmute. If the browser still blocks the unmute, the first click/key unmutes.
          if (stoppedByUser) { syncUI(); return; }
          // Wait a tick: calling play() again in the same microtask as the rejected play() can still be rejected.
          clearTimeout(_mutedRetryTimer);
          _mutedRetryTimer = setTimeout(function () { _startMutedFallback(0); }, 60);
        });
      }
      syncUI();
    }

    function onFirstInteract() {
      if (stoppedByUser) return;
      if (audio.paused) {
        if (!autoplayPending) return;
        autoplayPending = false;
        audio.muted = false;
        tryPlay();
        return;
      }
      if (audio.muted) {
        // Autoplay started muted because of browser policy -> unmute on first interaction
        autoplayPending = false;
        audio.muted = false;
        if (audio.paused) tryPlay();
        syncUI();
      }
    }

    playBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      autoplayPending = false;
      if (audio.paused) {
        stoppedByUser = false;
        try { localStorage.removeItem(STOP_KEY); } catch (err) {}
        tryPlay();
      } else {
        audio.pause();
        syncUI();
      }
    });

    stopBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      autoplayPending = false;
      stoppedByUser = true;
      try { localStorage.setItem(STOP_KEY, '1'); } catch (err) {}
      audio.pause();
      try { audio.currentTime = 0; } catch (err) {}
      syncUI();
    });

    volEl.addEventListener('input', function () {
      vol = Math.max(0, Math.min(1, (parseInt(volEl.value, 10) || 0) / 100));
      audio.volume = vol;
      audio.muted = false;
      paintVolume();
      syncUI();
      try { localStorage.setItem(VOL_KEY, String(vol)); } catch (err) {}
    });

    themeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      themeOff = !themeOff;
      document.body.classList.toggle('ccx-theme-off', themeOff);
      try { localStorage.setItem(THEME_KEY, themeOff ? '1' : '0'); } catch (err) {}
      if (themeOff) stopSnow();
      else if (reduced) drawStaticSnow();
      else startSnow();
      syncUI();
    });

    player.addEventListener('click', function (e) { e.stopPropagation(); });
    audio.addEventListener('play', syncUI);
    audio.addEventListener('pause', syncUI);
    audio.addEventListener('ended', function () {
      // Always restart from the beginning when the song finishes (in case the browser ignores .loop)
      if (stoppedByUser) { syncUI(); return; }
      try { audio.currentTime = 0; } catch (e) {}
      tryPlay();
    });
    document.addEventListener('pointerdown', onFirstInteract, true);
    document.addEventListener('mousedown', onFirstInteract, true);
    document.addEventListener('touchstart', onFirstInteract, true);
    document.addEventListener('keydown', onFirstInteract, true);
    document.addEventListener('click', onFirstInteract, true);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !stoppedByUser && audio.paused && autoplayPending) tryPlay();
    });

    syncUI();
    if (!stoppedByUser) tryPlay();
  });
})();
