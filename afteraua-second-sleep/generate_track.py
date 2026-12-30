"""
"Afteraua — Second Sleep" · generativer Mini-Track
Struktur: Akt 1 (Ausklang) → Akt 2 (Gegenbewegung) → Akt 3 (Morgen)
122 BPM, 4/4, ~2:24 · reine Synthese, keine Samples
"""
import numpy as np
import wave

SR = 22050
BPM = 122.0
BEAT = 60.0 / BPM          # 0.4918 s
BAR = 4 * BEAT             # 1.967 s
T1, T2, T3 = 24, 72, 24    # Dauer je Akt in Takten
TOTAL_BARS = T1 + T2 + T3
DUR = TOTAL_BARS * BAR
N = int(DUR * SR)
t = np.arange(N) / SR
L = np.zeros(N)
R = np.zeros(N)


def sec(start_s, dur_s):
    a, b = int(start_s * SR), min(int((start_s + dur_s) * SR), N)
    return a, b


def kick(sig, start_s, gain=0.9):
    """Sine-Drop 150→45 Hz, Decay 0.25 s"""
    a, b = sec(start_s, 0.25)
    if b <= a:
        return
    n = b - a
    tt = np.arange(n) / SR
    f = 45 + 105 * np.exp(-tt * 30)
    env = np.exp(-tt * 14)
    w = gain * env * np.sin(2 * np.pi * np.cumsum(f) / SR)
    sig[a:b] += w


def hat(sig, start_s, gain=0.15, dur=0.04):
    a, b = sec(start_s, dur)
    if b <= a:
        return
    n = b - a
    tt = np.arange(n) / SR
    noise = np.random.default_rng(7).standard_normal(n)
    noise -= noise.mean()
    # simple highpass: differenzieren
    hp = np.diff(noise, prepend=0)
    env = np.exp(-tt * 90)
    sig[a:b] += gain * env * hp / (np.abs(hp).max() + 1e-9)


def bass(sig, start_s, freq, dur_s, gain=0.35):
    a, b = sec(start_s, dur_s)
    if b <= a:
        return
    tt = np.arange(b - a) / SR
    env = np.minimum(tt / 0.01, 1) * np.exp(-tt * 2.2)
    w = gain * env * (np.sin(2 * np.pi * freq * tt) +
                      0.3 * np.sin(4 * np.pi * freq * tt))
    sig[a:b] += w


def pad(sigL, sigR, start_s, dur_s, chord, gain=0.10, pan=0.0):
    """Frequenzen in Hz, weiche Attack/Release"""
    a, b = sec(start_s, dur_s)
    if b <= a:
        return
    tt = np.arange(b - a) / SR
    attack = np.minimum(tt / (dur_s * 0.4), 1)
    release = np.minimum((dur_s - tt) / (dur_s * 0.4), 1)
    env = gain * attack * release
    w = np.zeros(b - a)
    for f in chord:
        det = 1 + 0.0015 * np.sin(2 * np.pi * 0.13 * tt)
        w += np.sin(2 * np.pi * f * tt * det) / len(chord)
        w += 0.4 * np.sin(2 * np.pi * f * 2 * tt * det) / len(chord)
    sigL[a:b] += w * env * (1 - max(pan, 0))
    sigR[a:b] += w * env * (1 - max(-pan, 0))


def NOTE(semi): return 440.0 * 2 ** (semi / 12)


Am = [NOTE(-3), NOTE(0), NOTE(4)]          # a, c, e
Fmaj = [NOTE(-7), NOTE(-3), NOTE(0)]       # f, a, c
Cmaj = [NOTE(-9), NOTE(-5), NOTE(-1)]      # c, e, g
Gmaj = [NOTE(-5), NOTE(-1), NOTE(2)]       # g, b, d

start = 0.0

# ============ AKT 1 — Der Ausklang (24 Takte) ============
# Ambient: Pads, kein Beat, Chime-Motiv
for i in range(24):
    chord = [Am, Fmaj, Cmaj, Gmaj][i % 4]
    pan = [-0.4, 0.4, -0.2, 0.2][i % 4]
    pad(L, R, start, BAR * 1.05, chord, gain=0.14, pan=pan)
    start += BAR
# Chime-Motiv (das wiederkehrende Motiv)
for k, off in enumerate([0, BEAT * 1.5, BEAT * 3]):
    a, b = sec(start * 0 + off + 2, 0.6)
    tt = np.arange(b - a) / SR
    env = np.exp(-tt * 5) * 0.12
    w = env * np.sin(2 * np.pi * NOTE(12) * tt)
    L[a:b] += w
    R[a:b] += w * 0.8

# ============ AKT 2 — Die Gegenbewegung (72 Takte) ============
start = T1 * BAR
for i in range(72):
    pos = start + i * BAR
    # Kick auf jedem Beat (ab Takt 4, Intro 4 Takte gefiltert)
    if i >= 4:
        for beat in range(4):
            kick(L, pos + beat * BEAT, gain=0.85)
            kick(R, pos + beat * BEAT, gain=0.85)
        # Offbeat-Hats
        for e in range(8):
            hat(L, pos + (e + 0.5) * BEAT / 2, gain=0.12 if e % 2 else 0.08)
    # Bassline: A-Grundton, Pump-Pattern
    root = [NOTE(-33), NOTE(-33), NOTE(-33), NOTE(-30)][i % 4]
    for beat in range(4):
        bass(L, pos + beat * BEAT, root, BEAT * 0.9, gain=0.30)
        bass(R, pos + beat * BEAT, root, BEAT * 0.9, gain=0.30)
    # Spannungspads ab Takt 16
    if i >= 16:
        chord = [Am, Fmaj, Cmaj, Gmaj][i % 4]
        pad(L, R, pos, BAR * 1.02, chord, gain=0.06,
            pan=(-0.3 if i % 2 else 0.3))
    # Peak-Abschnitt (Takt 24–40): zusätzliche Oktav-Bass
    if 24 <= i < 40:
        for beat in range(4):
            bass(L, pos + beat * BEAT, root * 2, BEAT * 0.5, gain=0.12)
    # Break (Takt 56–59): Kick aus, nur Pads + Hats
    if 56 <= i < 60:
        pass  # Kick/Hats wurden oben nur fuer i>=4 gelegt; hier neutral lassen
    if 56 <= i < 60:
        chord = [Fmaj, Gmaj, Am, Am][i - 56]
        pad(L, R, pos, BAR * 1.05, chord, gain=0.12, pan=0)

# ============ AKT 3 — Der Morgen (24 Takte) ============
start = (T1 + T2) * BAR
for i in range(24):
    pos = start + i * BAR
    chord = [Cmaj, Gmaj, Am, Fmaj][i % 4]
    # sanfter Beat, nur erste 16 Takte, dann Ausklang
    if i < 16:
        for beat in range(4):
            kick(L, pos + beat * BEAT, gain=0.5)
            kick(R, pos + beat * BEAT, gain=0.5)
            hat(L, pos + (beat + 0.5) * BEAT, gain=0.06)
        bass(L, pos, chord[0] / 2, BAR * 0.9, gain=0.18)
        bass(R, pos, chord[0] / 2, BAR * 0.9, gain=0.18)
    pad(L, R, pos, BAR * 1.08, chord, gain=0.13,
        pan=(0.25 if i % 2 else -0.25))
# Schluss-Chime: Motiv kehrt gereinigt zurueck
end_pos = start + 20 * BAR
for k, off in enumerate([0, BEAT * 2, BEAT * 4]):
    a, b = sec(end_pos + off, 1.2)
    tt = np.arange(b - a) / SR
    env = np.exp(-tt * 3) * 0.10
    w = env * np.sin(2 * np.pi * NOTE(12) * tt)
    L[a:b] += w * (1 if k % 2 == 0 else 0.7)
    R[a:b] += w * (0.7 if k % 2 == 0 else 1.0)

# ============ Master ============


def softclip(x):
    return np.tanh(x * 1.2) * 0.85


# fade in/out
fi = int(0.05 * SR)
fo = int(2.0 * SR)
for sig in (L, R):
    sig[:fi] *= np.linspace(0, 1, fi)
    sig[-fo:] *= np.linspace(1, 0, fo)

L, R = softclip(L), softclip(R)
peak = max(np.abs(L).max(), np.abs(R).max())
if peak > 0:
    L, R = L / peak * 0.95, R / peak * 0.95

mono = ((L + R) * 0.5 * 32767).astype(np.int16)

with wave.open("afteraua-second-sleep/preview-track.wav", "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(mono.tobytes())

print(f"OK: {DUR:.1f}s, {N} samples, BPM {BPM}")
