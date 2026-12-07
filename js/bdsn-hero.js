/**
 * Blue Dimension — audioreaktive Hero-Schicht für die V2-Startseite.
 *
 * Lädt das Referenz-Visual (assets/blue-dimension-reference-visual.svg) und
 * bettet es als dekorative Hintergrundebene in den Hero ein. Die Klassen-Hooks
 * des SVG werden an ein Dreiband-Audiosignal gekoppelt:
 *
 *   - Idle: subtile synthetische Animation (124 BPM), kein Netzwerk, kein Audio.
 *   - Mikrofon: optionale lokale Analyse über Web Audio AnalyserNode; das Audio
 *     verlässt das Gerät nicht, es gibt keine Aufnahme.
 *   - Brücke: window.BDSNHero.setBands(bass, mid, treble) mit Werten 0..1
 *     übergibt die Führung an einen externen Treiber (WebGPU-Pipeline,
 *     iVDJ-Bridge); release() gibt sie zurück.
 *
 * Barrierefreiheit: prefers-reduced-motion lässt die Schicht statisch. Die
 * Schicht ist dekorativ (aria-hidden); ohne sie bleibt der Hero voll
 * funktionsfähig. Keine Abhängigkeiten, kein Bundler.
 */
(function () {
  'use strict';

  var SVG_URL = 'assets/blue-dimension-reference-visual.svg';
  var IDLE_GAIN = 0.7; /* Subtilität der Idle-Animation (0..1) */

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }

  function init() {
    var host = document.querySelector('.hero-visual');
    if (!host || !window.fetch) return;
    fetch(SVG_URL).then(function (r) { return r.ok ? r.text() : null; }).then(function (txt) {
      if (!txt) return;
      host.innerHTML = txt;
      var svg = host.firstElementChild;
      if (!svg) return;
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      bind(svg, host);
    }).catch(function () { /* Hero bleibt ohne Visual-Schicht voll funktionsfähig */ });
  }

  function bind(svg, host) {
    var tunnel = svg.querySelector('.bdsn-tunnel');
    var grid = svg.querySelector('.bdsn-grid');
    var arcs = svg.querySelector('.bdsn-arcs');
    var wave = svg.querySelector('.bdsn-wave');
    var wavePath = svg.querySelector('#bdsn-wavepath');
    var vinylMark = svg.querySelector('.bdsn-vinyl-mark');
    var train = svg.querySelector('.bdsn-train');
    var dj = svg.querySelector('.bdsn-dj');
    if (!tunnel || !wave || !wavePath) return;

    wavePath.setAttribute('pathLength', '1000');
    wave.style.strokeDasharray = '1000';
    [tunnel, arcs].forEach(function (el) {
      if (!el) return;
      el.style.transformBox = 'view-box';
      el.style.transformOrigin = '800px 485px';
    });

    var mode = 'idle', raf = 0, rot = 0, dash = 0, phase = 0, visible = true;
    var audioCtx = null, analyser = null, micStream = null, freqData = null;
    var sm = { b: 0, m: 0, t: 0 };
    var micBtn = document.getElementById('bdsn-mic');

    function demoBands(ts) {
      var beat = (ts * 124 / 60) % 1, punch = Math.exp(-beat * 7);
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

    function apply(b, m, t) {
      tunnel.style.transform = 'scale(' + (1 + b * 0.05).toFixed(4) + ')';
      if (grid) grid.style.opacity = (0.55 + b * 0.45).toFixed(3);
      if (arcs) {
        arcs.style.opacity = (0.6 + m * 0.4).toFixed(3);
        arcs.style.transform = 'rotate(' + (m * 2.4 - 1.2).toFixed(2) + 'deg)';
      }
      dash -= 2 + (b + m) * 9;
      if (dash <= -1000) dash += 1000;
      wave.style.strokeDashoffset = dash.toFixed(1);
      wave.style.strokeWidth = (12 + t * 7).toFixed(1);
      if (vinylMark) {
        rot += 0.35 + b * 1.6 + t * 0.8;
        vinylMark.setAttribute('transform', 'rotate(' + (rot % 360).toFixed(1) + ')');
      }
      if (train) {
        phase += 0.016;
        train.setAttribute('transform', 'translate(' + (790 + Math.sin(phase * 0.4) * (4 + m * 10)).toFixed(1) + ' 590)');
      }
      if (dj) dj.style.opacity = (0.75 + t * 0.25).toFixed(3);
    }

    function loop(ts) {
      if (mode === 'external' || mode === 'stop' || !visible) { raf = 0; return; }
      var src = null;
      if (mode === 'idle') src = demoBands(ts / 1000);
      else if (mode === 'mic' && analyser) src = micBands();
      if (src) {
        sm.b = lerp(sm.b, src.b, 0.35); sm.m = lerp(sm.m, src.m, 0.35); sm.t = lerp(sm.t, src.t, 0.35);
        apply(sm.b, sm.m, sm.t);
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
      version: '1.0.0',
      get mode() { return mode; },
      setBands: function (b, m, t) {
        if (mode === 'mic') stopMic();
        mode = 'external';
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        apply(clamp01(b), clamp01(m), clamp01(t));
      },
      release: function () { mode = 'idle'; wake(); }
    };

    wake();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
