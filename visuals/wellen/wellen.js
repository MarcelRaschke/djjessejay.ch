/**
 * Blue Dimension Visual Lab — "Wellen im Takt".
 *
 * Audioreaktiver Visualizer für eine lokal gewählte Audiodatei.
 *
 *   Datei  → Object-URL (blob:) → <audio> → MediaElementSource → AnalyserNode → Lautsprecher
 *                                                          └→ Frequenz- und Zeitbereich → Canvas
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
  var IDLE_GAIN = 0.55;
  var FFT_SIZE = 2048;
  var COLORS = { bg: '1,6,17', cyan: [0, 217, 255], blue: [8, 124, 255], gold: [255, 212, 0] };
  // J•Ր-Emblem als Vektorpfade, identisch mit assets/j-main-seal.svg (viewBox 90 0 820 420).
  var SEAL_PATHS = [
    'M90 250h105v55c0 31 17 46 47 46 31 0 47-17 47-49V55h105v251c0 72-48 114-150 114-99 0-154-42-154-125v-45z',
    'M910 170L805 170L805 115C805 84 788 69 758 69C727 69 711 86 711 118L711 365L606 365L606 114C606 42 654 0 756 0C855 0 910 42 910 125L910 170Z'
  ];

  var canvas, ctx, stage, audio, readout, statusEl, fileName, freezeBtn, modeSel;
  var actx = null, analyser = null, freq = null, wave = null;
  var w = 1, h = 1, dpr = 1;
  var mode = 'wellen', frozen = false, raf = 0, objectUrl = null, frame = 0;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var level = { bass: 0, mid: 0, high: 0 };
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
    if (!AC) { setStatus('Dieser Browser unterstützt die Web Audio API nicht. Die Musik läuft, die Wellen bleiben im Leerlauf.', true); return false; }
    actx = new AC();
    analyser = actx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.78;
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

  // Pegel bei Frequenz f (Hz), linear zwischen zwei FFT-Bins interpoliert.
  function levelAt(f) {
    var pos = f / (actx.sampleRate / 2) * freq.length;
    var i = Math.min(freq.length - 2, Math.max(0, Math.floor(pos)));
    var k = pos - i;
    return (freq[i] * (1 - k) + freq[i + 1] * k) / 255;
  }

  // Logarithmische Frequenzachse: p = 0..1 → 40 Hz..16 kHz, wie ein Analyzer am Mischpult.
  function logFreq(p) { return 40 * Math.pow(16000 / 40, p); }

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
        bass: IDLE_GAIN * (0.18 + 0.5 * kick),
        mid: IDLE_GAIN * (0.25 + 0.12 * Math.sin(beat * Math.PI / 2)),
        high: IDLE_GAIN * (0.15 + 0.1 * Math.sin(beat * Math.PI * 4))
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

  function drawWaves(t) {
    var mid = h / 2, sec = t / 1000;
    var lineColor = mix(COLORS.cyan, COLORS.gold, Math.min(0.75, clamp01(level.bass * 1.5 - 0.45)));
    ctx.globalCompositeOperation = 'lighter';
    // Hintergrund-Wellen: Sinusschichten, moduliert von Mitten und Höhen.
    for (var layer = 0; layer < 4; layer++) {
      var amp = h * (0.05 + level.mid * 0.22) * (1 - layer * 0.18);
      var k = (2 + layer * 1.3) * Math.PI / w;
      var speed = 0.6 + layer * 0.35;
      ctx.beginPath();
      for (var x = 0; x <= w; x += 4 * dpr) {
        var y = mid + Math.sin(x * k + sec * speed + layer) * amp
          + Math.sin(x * k * 2.7 - sec * speed * 1.7) * amp * level.high * 0.8;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(layer % 2 ? COLORS.blue : COLORS.cyan, 0.22 - layer * 0.04);
      ctx.lineWidth = (1.5 + layer * 0.5) * dpr;
      ctx.stroke();
    }
    // Hauptlinie: echte Wellenform bei Wiedergabe, sonst Puls.
    ctx.beginPath();
    var n = 512;
    for (var i = 0; i <= n; i++) {
      var px = i / n * w, py;
      if (isLive()) {
        py = mid + ((wave[Math.floor(i / n * (wave.length - 1))] - 128) / 128) * h * 0.42;
      } else {
        var env = Math.sin(i / n * Math.PI);
        py = mid + Math.sin(i / n * Math.PI * 6 + sec * 2) * h * level.bass * 0.35 * env;
      }
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.shadowColor = rgba(lineColor, 0.9);
    ctx.shadowBlur = (8 + level.bass * 24) * dpr;
    ctx.strokeStyle = rgba(lineColor, 0.95);
    ctx.lineWidth = (2 + level.bass * 3) * dpr;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawSpectrum(t) {
    var bars = 64, gap = 2 * dpr, mid = h / 2;
    var bw = (w - gap * (bars - 1)) / bars;
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < bars; i++) {
      var v;
      if (isLive()) {
        // Mittelwert über die Bandbreite des Balkens auf der Log-Achse.
        var f0 = logFreq(i / bars), f1 = logFreq((i + 1) / bars);
        v = (levelAt(f0) + levelAt(Math.sqrt(f0 * f1)) + levelAt(f1)) / 3;
      } else {
        var p = i / bars;
        v = (p < 0.15 ? level.bass : p < 0.6 ? level.mid : level.high)
          * (0.6 + 0.4 * Math.sin(t / 400 + i * 0.5));
      }
      var bh = Math.max(2 * dpr, v * h * 0.46);
      var x = i * (bw + gap);
      var c = i < bars * 0.18 ? mix(COLORS.cyan, COLORS.gold, clamp01(v * 1.3 - 0.3)) : COLORS.cyan;
      ctx.fillStyle = rgba(c, 0.85);
      ctx.fillRect(x, mid - bh, bw, bh);
      ctx.fillStyle = rgba(COLORS.blue, 0.35);
      ctx.fillRect(x, mid, bw, bh * 0.6);
    }
  }

  function drawRing(t) {
    var cx = w / 2, cy = h / 2;
    var base = Math.min(w, h) * 0.2 * (1 + level.bass * 0.18);
    var spikes = 128;
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    for (var i = 0; i <= spikes; i++) {
      var a = (i / spikes) * Math.PI * 2 - Math.PI / 2;
      var v;
      if (isLive()) {
        // Vierfache Symmetrie wie ein Chladni-Muster: pro Viertel einmal 40 Hz → 8 kHz → 40 Hz.
        var seg = (i % (spikes / 4)) / (spikes / 4);
        var tri = 1 - Math.abs(2 * seg - 1);
        v = Math.pow(levelAt(40 * Math.pow(8000 / 40, tri)), 1.4);
      } else {
        v = level.mid * (0.5 + 0.5 * Math.sin(i * 0.7 + t / 300));
      }
      var r = base + v * Math.min(w, h) * 0.22;
      var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.shadowColor = rgba(COLORS.cyan, 0.9);
    ctx.shadowBlur = 14 * dpr;
    ctx.strokeStyle = rgba(COLORS.cyan, 0.9);
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    // Konzentrische Signalringe, Abstand im Takt.
    for (var k = 1; k <= 3; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, base * (0.55 + k * 0.08) + level.high * 10 * dpr * k, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(COLORS.blue, 0.25 / k);
      ctx.lineWidth = dpr;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    drawSeal(cx, cy, base * 0.9);
  }

  function drawSeal(cx, cy, size) {
    if (!seal) return;
    var s = size / 820;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.translate(cx - 500 * s, cy - 210 * s);
    ctx.scale(s, s);
    ctx.fillStyle = rgba(COLORS.gold, 0.6 + level.bass * 0.4);
    ctx.shadowColor = rgba(COLORS.gold, 0.8);
    ctx.shadowBlur = (6 + level.bass * 20) * dpr / s;
    for (var i = 0; i < seal.length; i++) ctx.fill(seal[i]);
    ctx.beginPath();
    ctx.arc(500, 210, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function updateReadout() {
    if (frame % 8 !== 0) return;
    var state = frozen ? 'STANDBILD' : isLive() ? 'LIVE' : 'IDLE · ' + BPM + ' BPM';
    readout.textContent = state + ' · B ' + level.bass.toFixed(2) + ' · M ' + level.mid.toFixed(2) + ' · H ' + level.high.toFixed(2);
  }

  function draw(t) {
    frame++;
    readBands(t);
    if (!frozen) {
      fade(mode === 'spektrum' ? 0.5 : 0.24);
      if (mode === 'spektrum') drawSpectrum(t);
      else if (mode === 'ring') drawRing(t);
      else drawWaves(t);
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
    canvas = $('wave');
    stage = $('stage');
    audio = $('audio');
    readout = $('readout');
    statusEl = $('status');
    fileName = $('file-name');
    freezeBtn = $('freeze');
    modeSel = $('mode');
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
    modeSel.addEventListener('change', function () { mode = modeSel.value; start(); });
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
