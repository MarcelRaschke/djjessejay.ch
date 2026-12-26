/**
 * Blue Dimension — audioreaktive Hero-Schicht für die V2-Startseite.
 *
 * Zeichnet eine generative Canvas-Ambient-Ebene (Signaltunnel, Schaltkreis-
 * Trassen, Wellenform, Signal-Scheibe mit J•Ր-Siegel) in .hero-visual und
 * koppelt sie an ein Dreiband-Audiosignal — im selben Aufbau wie
 * visuals/wellen/wellen.js:
 *
 *   - Idle: synthetischer Puls im Takt (124 BPM), kein Netzwerk, kein Audio.
 *   - Mikrofon: optionale lokale Analyse über Web Audio AnalyserNode; das Audio
 *     verlässt das Gerät nicht, es gibt keine Aufnahme.
 *   - Brücke: window.BDSNHero.setBands(bass, mid, treble) mit Werten 0..1
 *     übergibt die Führung an einen externen Treiber (WebGPU-Pipeline,
 *     iVDJ-Bridge); release() gibt sie zurück.
 *
 * Barrierefreiheit: prefers-reduced-motion zeigt ein einzelnes statisches
 * Bild, keine Schleife, kein Mikrofon-Button. Die Schicht ist dekorativ
 * (aria-hidden); ohne sie bleibt der Hero voll funktionsfähig. Keine
 * Abhängigkeiten, kein Bundler.
 */
(function () {
  'use strict';

  var BPM = 124;
  var IDLE_GAIN = 0.7;
  var COLORS = { cyan: [0, 217, 255], blue: [8, 124, 255], gold: [255, 212, 0] };
  // J•Ր-Emblem als Vektorpfade, identisch mit assets/j-main-seal.svg (viewBox 90 0 820 420).
  var SEAL_PATHS = [
    'M90 250h105v55c0 31 17 46 47 46 31 0 47-17 47-49V55h105v251c0 72-48 114-150 114-99 0-154-42-154-125v-45z',
    'M910 170L805 170L805 115C805 84 788 69 758 69C727 69 711 86 711 118L711 365L606 365L606 114C606 42 654 0 756 0C855 0 910 42 910 125L910 170Z'
  ];
  // Schaltkreis-Trassen vom Signalkern nach außen, normierte Koordinaten (0..1).
  var TRACES = [
    [[0.50, 0.38], [0.50, 0.20], [0.30, 0.20], [0.30, 0.06]],
    [[0.50, 0.38], [0.69, 0.38], [0.69, 0.15], [0.88, 0.15]],
    [[0.50, 0.38], [0.33, 0.50], [0.13, 0.50], [0.13, 0.69]],
    [[0.50, 0.38], [0.67, 0.55], [0.67, 0.74], [0.89, 0.74]],
    [[0.50, 0.38], [0.50, 0.58], [0.39, 0.58], [0.39, 0.85]],
    [[0.50, 0.38], [0.57, 0.28], [0.79, 0.28], [0.79, 0.09]]
  ];

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function mix(a, b, k) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * k); }); }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  function init() {
    var host = document.querySelector('.hero-visual');
    if (!host) return;
    var canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    var ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;

    var dpr = 1, w = 1, h = 1;
    var seal = window.Path2D ? SEAL_PATHS.map(function (d) { return new Path2D(d); }) : null;
    var last = { b: 0, m: 0, t: 0 };

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var r = host.getBoundingClientRect();
      var nw = Math.max(1, Math.round(r.width * dpr));
      var nh = Math.max(1, Math.round(r.height * dpr));
      if (nw !== canvas.width || nh !== canvas.height) {
        canvas.width = nw; canvas.height = nh;
        w = nw; h = nh;
      }
      render(last.b, last.m, last.t);
    }

    // ---------- Zeichnen ----------

    function drawTunnel(b) {
      var cx = w * 0.5, cy = h * 0.4;
      var base = Math.min(w, h) * (0.1 + b * 0.012);
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < 5; i++) {
        var k = (i + 1) / 5;
        var rx = base * (1 + k * 5.2), ry = rx * 0.56;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        var c = mix(COLORS.cyan, COLORS.blue, k);
        ctx.strokeStyle = rgba(c, 0.22 + (1 - k) * 0.22);
        ctx.lineWidth = (1 + (1 - k) * 1.6) * dpr;
        ctx.stroke();
      }
    }

    function drawCircuit(m, t, phase) {
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < TRACES.length; i++) {
        var pts = TRACES[i], col = i % 3 === 0 ? COLORS.cyan : i % 3 === 1 ? COLORS.blue : COLORS.gold;
        ctx.beginPath();
        for (var p = 0; p < pts.length; p++) {
          var x = pts[p][0] * w, y = pts[p][1] * h;
          if (p === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(col, 0.16 + m * 0.18);
        ctx.lineWidth = 1.4 * dpr;
        ctx.stroke();
        for (var n = 1; n < pts.length; n++) {
          var nx = pts[n][0] * w, ny = pts[n][1] * h;
          var glow = clamp01(0.4 + 0.5 * Math.sin(phase * 2 + i * 1.3 + n * 0.6)) * (0.35 + t * 0.65);
          ctx.beginPath();
          ctx.arc(nx, ny, (1.6 + glow * 2.2) * dpr, 0, Math.PI * 2);
          ctx.fillStyle = rgba(col, 0.25 + glow * 0.55);
          ctx.shadowColor = rgba(col, 0.8);
          ctx.shadowBlur = (3 + glow * 9) * dpr;
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
    }

    function drawWave(b, t, dash) {
      var midY = h * 0.72, amp = h * (0.03 + b * 0.05);
      var col = mix(COLORS.cyan, COLORS.gold, clamp01(b * 1.4 - 0.3));
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      var n = 96;
      for (var i = 0; i <= n; i++) {
        var x = (i / n) * w;
        var y = midY + Math.sin(i / n * Math.PI * 5 + dash * 0.015) * amp
          + Math.sin(i / n * Math.PI * 11 - dash * 0.03) * amp * 0.4 * t;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.shadowColor = rgba(col, 0.85);
      ctx.shadowBlur = (5 + b * 14) * dpr;
      ctx.strokeStyle = rgba(col, 0.55);
      ctx.lineWidth = (1.6 + b * 2.2) * dpr;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    function drawDisc(b, t, rot) {
      var cx = w * 0.095, cy = h * 0.94, r = Math.min(w, h) * 0.07;
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(COLORS.cyan, 0.3 + b * 0.25);
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(COLORS.blue, 0.28);
      ctx.lineWidth = dpr;
      ctx.stroke();
      if (seal) {
        var s = (r * 0.68) / 820;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.translate(cx, cy);
        ctx.rotate(rot * Math.PI / 180 * 0.08);
        ctx.scale(s, s);
        ctx.translate(-500, -210);
        ctx.fillStyle = rgba(COLORS.gold, 0.55 + b * 0.35);
        ctx.shadowColor = rgba(COLORS.gold, 0.75);
        ctx.shadowBlur = (4 + b * 14) * dpr / s;
        for (var i = 0; i < seal.length; i++) ctx.fill(seal[i]);
        ctx.restore();
      }
      ctx.shadowBlur = 0;
    }

    function drawCaption() {
      ctx.globalCompositeOperation = 'source-over';
      ctx.font = (11 * dpr) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
      ctx.fillStyle = rgba(COLORS.cyan, 0.34);
      ctx.textBaseline = 'bottom';
      ctx.fillText('SIGNAL 97.5 MHz · BLUE DIMENSION · ZÜRICH · EST. 1997', 14 * dpr, h - 12 * dpr);
    }

    var rot = 0, dash = 0, phase = 0;

    function render(b, m, t) {
      last.b = b; last.m = m; last.t = t;
      if (w <= 1 || h <= 1) return;
      rot += 0.35 + b * 1.6 + t * 0.8;
      dash -= 2 + (b + m) * 9;
      phase += 0.02 + m * 0.05;
      ctx.clearRect(0, 0, w, h);
      drawTunnel(b);
      drawCircuit(m, t, phase);
      drawWave(b, t, dash);
      drawDisc(b, t, rot);
      drawCaption();
    }

    resize();

    if (window.ResizeObserver) new ResizeObserver(resize).observe(host);
    else window.addEventListener('resize', resize);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    bind(host, render);
  }

  function bind(host, render) {
    var mode = 'idle', raf = 0, visible = true;
    var audioCtx = null, analyser = null, micStream = null, freqData = null;
    var sm = { b: 0, m: 0, t: 0 };
    var micBtn = document.getElementById('bdsn-mic');

    function demoBands(ts) {
      var beat = (ts * BPM / 60) % 1, punch = Math.exp(-beat * 7);
      return {
        b: clamp01((0.18 + 0.82 * punch * (0.65 + 0.35 * Math.sin(ts * 0.13))) * IDLE_GAIN),
        m: clamp01((0.24 + 0.2 * (0.5 + 0.5 * Math.sin(ts * 1.7 + 1)) + 0.16 * punch) * IDLE_GAIN),
        t: clamp01((0.15 + 0.3 * (0.5 + 0.5 * Math.sin(ts * 3.1)) * (0.5 + 0.5 * Math.sin(ts * 0.7))) * IDLE_GAIN)
      };
    }

    function micBands() {
      analyser.getByteFrequencyData(freqData);
      var n = freqData.length, hz = audioCtx.sampleRate / 2 / n;
      function avg(lo, hi) {
        var a = Math.max(1, Math.round(lo / hz)), b = Math.min(n, Math.round(hi / hz)), s = 0;
        for (var i = a; i < b; i++) s += freqData[i];
        return s / ((b - a) * 255);
      }
      return { b: avg(30, 150), m: avg(150, 2000), t: avg(2000, 9000) };
    }

    function loop(ts) {
      if (mode === 'external' || mode === 'stop' || !visible) { raf = 0; return; }
      var src = null;
      if (mode === 'idle') src = demoBands(ts / 1000);
      else if (mode === 'mic' && analyser) src = micBands();
      if (src) {
        sm.b = lerp(sm.b, src.b, 0.35); sm.m = lerp(sm.m, src.m, 0.35); sm.t = lerp(sm.t, src.t, 0.35);
        render(sm.b, sm.m, sm.t);
      }
      raf = requestAnimationFrame(loop);
    }

    function wake() { if (!raf && mode !== 'stop' && mode !== 'external') raf = requestAnimationFrame(loop); }

    function stopMic() {
      if (micStream) { micStream.getTracks().forEach(function (tr) { tr.stop(); }); micStream = null; }
      if (audioCtx) { audioCtx.close(); audioCtx = null; }
      analyser = null; freqData = null;
      if (micBtn) { micBtn.classList.remove('active'); micBtn.textContent = 'Hero audioreaktiv — Mikrofon'; }
    }

    if (micBtn && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      micBtn.hidden = false;
      micBtn.addEventListener('click', function () {
        if (mode === 'mic') { stopMic(); mode = 'idle'; wake(); return; }
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          micStream = stream;
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          var src = audioCtx.createMediaStreamSource(stream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.82;
          src.connect(analyser);
          freqData = new Uint8Array(analyser.frequencyBinCount);
          mode = 'mic';
          micBtn.classList.add('active');
          micBtn.textContent = 'Mikrofon trennen';
          wake();
        }).catch(function () {
          micBtn.textContent = 'Mikrofonzugriff verweigert';
          setTimeout(function () { micBtn.textContent = 'Hero audioreaktiv — Mikrofon'; }, 2600);
        });
      });
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) wake();
      }).observe(host.closest('.hero') || host);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
      else wake();
    });

    window.BDSNHero = {
      version: '2.0.0',
      get mode() { return mode; },
      setBands: function (b, m, t) {
        if (mode === 'mic') stopMic();
        mode = 'external';
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        render(clamp01(b), clamp01(m), clamp01(t));
      },
      release: function () { mode = 'idle'; wake(); }
    };

    wake();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
