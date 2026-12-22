/**
 * Blue Dimension Visual Lab — "Signalmatrix".
 *
 * Audioreaktiver Visualizer für eine lokal gewählte Audiodatei: Signaltunnel,
 * Schaltkreis-Trassen und eine rotierende Signal-Scheibe mit dem J•Ր-Siegel.
 *
 *   Datei  → Object-URL (blob:) → <audio> → MediaElementSource → AnalyserNode → Lautsprecher
 *                                                          └→ Frequenzbänder → Canvas
 *
 * Datenschutz: Die Datei verlässt das Gerät nicht. Dieses Skript macht keinen
 * Netzwerkzugriff (kein fetch, kein XHR, kein WebSocket) und speichert nichts.
 *
 * Läuft unter der Site-CSP (script-src 'self', media-src blob:), ohne eval,
 * ohne innerHTML, ohne Abhängigkeiten. prefers-reduced-motion: ohne Wiedergabe
 * bleibt das Bild stehen. Bei verstecktem Tab pausiert die Zeichenschleife.
 */
(function () {
  'use strict';

  var BPM = 124;
  var IDLE_GAIN = 0.6;
  var FFT_SIZE = 2048;
  var COLORS = { bg: '1,6,17', cyan: [0, 217, 255], blue: [8, 124, 255], gold: [255, 212, 0] };
  // J•Ր-Emblem als Vektorpfade, identisch mit assets/j-main-seal.svg (viewBox 90 0 820 420).
  var SEAL_PATHS = [
    'M90 250h105v55c0 31 17 46 47 46 31 0 47-17 47-49V55h105v251c0 72-48 114-150 114-99 0-154-42-154-125v-45z',
    'M910 170L805 170L805 115C805 84 788 69 758 69C727 69 711 86 711 118L711 365L606 365L606 114C606 42 654 0 756 0C855 0 910 42 910 125L910 170Z'
  ];
  // Schaltkreis-Trassen vom Signalkern nach außen, normierte Koordinaten (0..1).
  var TRACES = [
    [[0.5, 0.5], [0.5, 0.22], [0.26, 0.22], [0.26, 0.04]],
    [[0.5, 0.5], [0.74, 0.5], [0.74, 0.18], [0.96, 0.18]],
    [[0.5, 0.5], [0.5, 0.78], [0.74, 0.78], [0.74, 0.96]],
    [[0.5, 0.5], [0.26, 0.5], [0.26, 0.78], [0.04, 0.78]],
    [[0.5, 0.5], [0.3, 0.3], [0.1, 0.3], [0.1, 0.08]],
    [[0.5, 0.5], [0.7, 0.3], [0.9, 0.3], [0.9, 0.08]],
    [[0.5, 0.5], [0.7, 0.7], [0.9, 0.7], [0.9, 0.92]],
    [[0.5, 0.5], [0.3, 0.7], [0.1, 0.7], [0.1, 0.92]]
  ];

  var canvas, ctx, stage, audio, readout, statusEl, fileName, freezeBtn;
  var actx = null, analyser = null, freq = null, wave = null;
  var w = 1, h = 1, dpr = 1;
  var frozen = false, raf = 0, objectUrl = null, frame = 0;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var level = { bass: 0, mid: 0, high: 0 };
  var rot = 0, phase = 0;
  var seal = null;

  function $(id) { return document.getElementById(id); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mix(a, b, k) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * k); }); }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  function setStatus(text, isError) {
    statusEl.textContent = text || '';
    statusEl.classList.toggle('error', !!isError);
  }

  function isLive() { return !!(actx && audio && !audio.paused && !audio.ended); }

  // ---------- Layout ----------

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    var r = canvas.getBoundingClientRect();
    var nw = Math.max(1, Math.round(r.width * dpr));
    var nh = Math.max(1, Math.round(r.height * dpr));
    if (nw !== canvas.width || nh !== canvas.height) {
      canvas.width = nw; canvas.height = nh;
      w = nw; h = nh;
      ctx.fillStyle = 'rgb(' + COLORS.bg + ')';
      ctx.fillRect(0, 0, w, h);
    }
    if (!raf) draw(performance.now());
  }

  // ---------- Audio ----------

  function ensureGraph() {
    if (actx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { setStatus('Dieser Browser unterstützt die Web Audio API nicht. Die Musik läuft, die Matrix bleibt im Leerlauf.', true); return false; }
    actx = new AC();
    analyser = actx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.8;
    var src = actx.createMediaElementSource(audio);
    src.connect(analyser);
    analyser.connect(actx.destination);
    freq = new Uint8Array(analyser.frequencyBinCount);
    wave = new Uint8Array(analyser.fftSize);
    return true;
  }

  function bandAverage(lo, hi) {
    var nyquist = actx.sampleRate / 2, n = freq.length;
    var a = Math.max(0, Math.floor(lo / nyquist * n));
    var b = Math.min(n - 1, Math.ceil(hi / nyquist * n));
    var sum = 0;
    for (var i = a; i <= b; i++) sum += freq[i];
    return sum / ((b - a + 1) * 255);
  }

  function readBands(t) {
    var target;
    if (isLive()) {
      analyser.getByteFrequencyData(freq);
      analyser.getByteTimeDomainData(wave);
      target = { bass: bandAverage(20, 150), mid: bandAverage(150, 2000), high: bandAverage(2000, 12000) };
    } else {
      // Leerlauf: synthetischer Puls im Takt, ohne Audio.
      var beat = (t / 1000) * BPM / 60;
      var kick = Math.pow(Math.max(0, Math.cos(beat * Math.PI * 2)), 10);
      target = {
        bass: IDLE_GAIN * (0.18 + 0.55 * kick),
        mid: IDLE_GAIN * (0.26 + 0.14 * Math.sin(beat * Math.PI / 2)),
        high: IDLE_GAIN * (0.18 + 0.12 * Math.sin(beat * Math.PI * 4))
      };
    }
    level.bass += (target.bass - level.bass) * 0.35;
    level.mid += (target.mid - level.mid) * 0.2;
    level.high += (target.high - level.high) * 0.2;
  }

  // ---------- Zeichnen ----------

  function fade(alpha) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(' + COLORS.bg + ',' + alpha + ')';
    ctx.fillRect(0, 0, w, h);
  }

  function drawTunnel(cx, cy) {
    var base = Math.min(w, h) * (0.06 + level.bass * 0.012);
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 7; i++) {
      var k = (i + 1) / 7;
      var r = base * (1 + k * 7.5);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.62, 0, 0, Math.PI * 2);
      var c = mix(COLORS.cyan, COLORS.blue, k);
      ctx.strokeStyle = rgba(c, 0.16 + (1 - k) * 0.22);
      ctx.lineWidth = (1 + (1 - k) * 2) * dpr;
      ctx.stroke();
    }
  }

  function drawCircuit(cx, cy) {
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < TRACES.length; i++) {
      var pts = TRACES[i], col = i % 3 === 0 ? COLORS.cyan : i % 3 === 1 ? COLORS.blue : COLORS.gold;
      ctx.beginPath();
      for (var p = 0; p < pts.length; p++) {
        var x = pts[p][0] * w, y = pts[p][1] * h;
        if (p === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(col, 0.22 + level.mid * 0.3);
      ctx.lineWidth = 1.8 * dpr;
      ctx.stroke();
      for (var n = 1; n < pts.length; n++) {
        var nx = pts[n][0] * w, ny = pts[n][1] * h;
        var glow = clamp01(0.4 + 0.5 * Math.sin(phase * 2 + i * 1.3 + n * 0.6)) * (0.35 + level.high * 0.65);
        ctx.beginPath();
        ctx.arc(nx, ny, (2 + glow * 3.2) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = rgba(col, 0.3 + glow * 0.6);
        ctx.shadowColor = rgba(col, 0.9);
        ctx.shadowBlur = (4 + glow * 14) * dpr;
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  }

  function drawWave() {
    var midY = h * 0.5, col = mix(COLORS.cyan, COLORS.gold, clamp01(level.bass * 1.4 - 0.3));
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    var n = 480;
    for (var i = 0; i <= n; i++) {
      var x = (i / n) * w, y;
      if (isLive()) {
        y = midY + ((wave[Math.floor(i / n * (wave.length - 1))] - 128) / 128) * h * 0.3;
      } else {
        var env = Math.sin(i / n * Math.PI);
        y = midY + Math.sin(i / n * Math.PI * 7 + phase * 2) * h * 0.08 * (0.3 + level.bass) * env;
      }
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.shadowColor = rgba(col, 0.9);
    ctx.shadowBlur = (6 + level.bass * 20) * dpr;
    ctx.strokeStyle = rgba(col, 0.9);
    ctx.lineWidth = (1.8 + level.bass * 3) * dpr;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawDisc(cx, cy) {
    var r = Math.min(w, h) * (0.13 + level.bass * 0.012);
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(COLORS.cyan, 0.5 + level.bass * 0.3);
    ctx.lineWidth = 2.4 * dpr;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(COLORS.blue, 0.4);
    ctx.lineWidth = 1.4 * dpr;
    ctx.stroke();
    // Konzentrische Signalringe, Abstand im Takt der Höhen.
    for (var k = 1; k <= 3; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * (0.68 + k * 0.08) + level.high * 12 * dpr * k, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(COLORS.blue, 0.22 / k);
      ctx.lineWidth = dpr;
      ctx.stroke();
    }
    if (seal) {
      var s = (r * 0.66) / 820;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.translate(cx, cy);
      ctx.rotate(rot * Math.PI / 180 * 0.1);
      ctx.scale(s, s);
      ctx.translate(-500, -210);
      ctx.fillStyle = rgba(COLORS.gold, 0.6 + level.bass * 0.35);
      ctx.shadowColor = rgba(COLORS.gold, 0.85);
      ctx.shadowBlur = (6 + level.bass * 22) * dpr / s;
      for (var i = 0; i < seal.length; i++) ctx.fill(seal[i]);
      ctx.restore();
    }
  }

  function updateReadout() {
    if (frame % 8 !== 0) return;
    var state = frozen ? 'STANDBILD' : isLive() ? 'LIVE' : 'IDLE · ' + BPM + ' BPM';
    readout.textContent = state + ' · B ' + level.bass.toFixed(2) + ' · M ' + level.mid.toFixed(2) + ' · H ' + level.high.toFixed(2);
  }

  function draw(t) {
    frame++;
    readBands(t);
    rot += 0.3 + level.bass * 1.4 + level.high * 0.7;
    phase += 0.02 + level.mid * 0.05;
    if (!frozen) {
      fade(0.22);
      var cx = w * 0.5, cy = h * 0.5;
      drawTunnel(cx, cy);
      drawCircuit(cx, cy);
      drawWave();
      drawDisc(cx, cy);
    }
    updateReadout();
  }

  // ---------- Schleife ----------

  function shouldAnimate() {
    if (document.hidden) return false;
    if (reduceMotion && !isLive()) return false;
    return true;
  }

  function loop(t) {
    raf = 0;
    draw(t);
    if (shouldAnimate()) raf = requestAnimationFrame(loop);
  }

  function start() {
    if (!raf && shouldAnimate()) raf = requestAnimationFrame(loop);
    else if (!raf) draw(performance.now());
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // ---------- Bedienung ----------

  function looksLikeAudio(file) {
    if (file.type) return file.type.indexOf('audio/') === 0 || file.type === 'video/ogg';
    return /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aif|aiff)$/i.test(file.name);
  }

  function onFile() {
    var input = $('file');
    var file = input.files && input.files[0];
    if (!file) return;
    if (!looksLikeAudio(file)) {
      setStatus('Das ist keine Audiodatei. Bitte eine Datei wie MP3, WAV oder FLAC wählen.', true);
      input.value = '';
      return;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    audio.src = objectUrl;
    fileName.textContent = file.name;
    setStatus('Bereit. Wiedergabe im Player starten.');
  }

  function onPlay() {
    if (ensureGraph() && actx.state === 'suspended') actx.resume();
    setStatus('');
    start();
  }

  function onFreeze() {
    frozen = !frozen;
    freezeBtn.setAttribute('aria-pressed', String(frozen));
    freezeBtn.textContent = frozen ? 'Bild fortsetzen' : 'Bild anhalten';
    updateReadout();
  }

  function onFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (stage.requestFullscreen) stage.requestFullscreen().catch(function () {
      setStatus('Vollbild ist in diesem Browser nicht verfügbar.', true);
    });
  }

  function init() {
    canvas = $('matrix');
    stage = $('stage');
    audio = $('audio');
    readout = $('readout');
    statusEl = $('status');
    fileName = $('file-name');
    freezeBtn = $('freeze');
    if (!canvas || !canvas.getContext) return;
    ctx = canvas.getContext('2d');
    if (window.Path2D) seal = SEAL_PATHS.map(function (d) { return new Path2D(d); });

    $('controls').hidden = false;
    if (!stage.requestFullscreen) $('fullscreen').hidden = true;

    $('file').addEventListener('change', onFile);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', start);
    audio.addEventListener('ended', start);
    audio.addEventListener('error', function () {
      if (audio.getAttribute('src')) setStatus('Dieses Format kann der Browser nicht abspielen. Bitte eine andere Datei wählen.', true);
    });
    freezeBtn.addEventListener('click', onFreeze);
    $('fullscreen').addEventListener('click', onFullscreen);

    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
    window.addEventListener('pagehide', function () {
      stop();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (actx && actx.close) actx.close();
    });
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener('resize', resize);

    resize();
    start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
