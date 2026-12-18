"""Original background tracks for the music library (synthesised from scratch,
no samples, no existing melodies), so they are free to use on any post.

Usage: python tools/compose_library.py <out_dir>
"""
import sys, os
import numpy as np
import soundfile as sf

SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else "public/music"


class Track:
    def __init__(self, dur, seed):
        self.n = int(SR * dur)
        self.L = np.zeros(self.n)
        self.R = np.zeros(self.n)
        self.rng = np.random.default_rng(seed)
        self.dur = dur

    def add(self, sig, t, gain, pan=0.0):
        s = int(t * SR)
        if s >= self.n or s < 0:
            return
        e = min(self.n, s + len(sig))
        g = gain * 2 ** 0.5 / 2
        self.L[s:e] += sig[: e - s] * g * (1 - pan)
        self.R[s:e] += sig[: e - s] * g * (1 + pan)

    def ks(self, f, dur, damp=2, decay=0.996):
        n = int(SR * dur)
        p = max(2, int(SR / f))
        buf = self.rng.uniform(-1, 1, p)
        for _ in range(damp):
            buf = 0.5 * (buf + np.roll(buf, 1))
        out = np.zeros(n)
        i = 0
        while i < n:
            k = min(p, n - i)
            out[i : i + k] = buf[:k]
            buf = decay * 0.5 * (buf + np.roll(buf, -1))
            i += k
        return out * np.minimum(1, np.arange(n) / (0.003 * SR))

    def finish(self, name, reverb=0.25, fade_in=1.5, fade_out=4.0):
        # simple stereo reverb: convolve with decaying noise
        ir_n = int(SR * 2.2)
        tt = np.arange(ir_n) / SR
        for ch, seed in ((self.L, 1), (self.R, 2)):
            ir = np.random.default_rng(seed).normal(size=ir_n) * np.exp(-tt * 3.2)
            ir[0] = 0
            wet = np.fft.irfft(np.fft.rfft(ch, len(ch) + ir_n) * np.fft.rfft(ir, len(ch) + ir_n))[: len(ch)]
            ch += wet / np.max(np.abs(wet) + 1e-9) * np.max(np.abs(ch)) * reverb
        x = np.stack([self.L, self.R], 1)
        env = np.ones(self.n)
        fi, fo = int(SR * fade_in), int(SR * fade_out)
        env[:fi] = np.linspace(0, 1, fi)
        env[-fo:] = np.linspace(1, 0, fo)
        x *= env[:, None]
        # loudness to roughly -18 LUFS-ish (RMS target), peak safe
        rms = np.sqrt(np.mean(x**2))
        x *= 0.11 / max(rms, 1e-9)
        x = np.tanh(x * 1.1) / np.tanh(1.1)
        x *= 0.89 / max(np.max(np.abs(x)), 1e-9) if np.max(np.abs(x)) > 0.89 else 1
        path = os.path.join(OUT, name + ".wav")
        sf.write(path, x.astype(np.float32), SR)
        return path


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def pad(freqs, dur, bright=6):
    n = int(SR * dur)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.13):
            ff = f * 2 ** (det / 12)
            for h in range(1, bright + 1):
                s += np.sin(2 * np.pi * ff * h * t + h) / (h**1.6)
    env = np.minimum(1, t / 1.2) * np.minimum(1, (dur - t) / 1.2)
    return s * env / (len(freqs) * 3)


def kick(T):
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    f = 110 * np.exp(-t * 18) + 45
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)


def noise_hit(T, dur, decay, hp=True):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = T.rng.normal(size=n) * np.exp(-t * decay)
    if hp:
        x = x - np.convolve(x, np.ones(6) / 6, "same")
    return x


def tone_drum(f, decay=14, dur=0.35):
    n = int(dur * SR)
    t = np.arange(n) / SR
    ff = f * (1 + 0.3 * np.exp(-t * 40))
    return np.sin(2 * np.pi * np.cumsum(ff) / SR) * np.exp(-t * decay)


# ---------------------------------------------------------------- documentary
def documentary():
    T = Track(110, 11)
    bpm = 72
    beat = 60 / bpm
    bar = 4 * beat
    prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]  # Am F C G
    t = 0.0
    k = 0
    while t < T.dur - bar:
        ch = prog[k % 4]
        T.add(pad([hz(m) for m in ch] + [hz(ch[0] - 12)], bar * 1.15), t, 0.5)
        if k >= 2:  # soft piano-ish arpeggio enters
            for i in range(8):
                m = ch[[0, 1, 2, 1, 0, 2, 1, 2][i]] + 12
                T.add(T.ks(hz(m), 2.2, damp=3, decay=0.997), t + i * beat / 2 + T.rng.normal(0, 0.006), 0.22, (-0.3 if i % 2 else 0.3))
        if k >= 6 and k % 2 == 0:
            T.add(T.ks(hz(ch[0] - 12), 3.5, damp=4, decay=0.998), t, 0.35)
        t += bar
        k += 1
    return T.finish("documentary-calm", reverb=0.4)


# ---------------------------------------------------------------- savanna groove
def savanna():
    T = Track(105, 22)
    bpm = 104
    beat = 60 / bpm
    bar = 4 * beat
    penta = [62, 64, 66, 69, 71, 74, 76, 78]  # D major pentatonic
    t = 0.0
    k = 0
    while t < T.dur - bar:
        for s in range(16):
            tt = t + s * beat / 4 + T.rng.normal(0, 0.003)
            T.add(noise_hit(T, 0.06, 60), tt, 0.10 + (0.06 if s % 4 == 2 else 0), 0.4)  # shaker
            if k >= 1 and s in (0, 6, 8, 11):
                T.add(kick(T), tt, 0.55)
            if k >= 2 and s in (3, 7, 10, 14):
                T.add(tone_drum(220 if s % 2 else 180), tt, 0.32, -0.3)  # congas
            if k >= 2 and s in (4, 12):
                T.add(noise_hit(T, 0.18, 22), tt, 0.22, 0.1)  # clap-ish
        if k >= 3:  # kalimba riff
            riff = [0, 2, 4, 2, 5, 4, 2, 1] if (k // 4) % 2 == 0 else [3, 4, 5, 7, 5, 4, 2, 0]
            for i, d in enumerate(riff):
                T.add(T.ks(hz(penta[d] + 12), 1.4, damp=1, decay=0.993), t + i * beat / 2, 0.20, 0.25)
        bass = [50, 50, 57, 55] if (k % 2) == 0 else [47, 47, 55, 54]
        if k >= 1:
            for i, m in enumerate(bass):
                n = int(beat * 0.9 * SR)
                tb = np.arange(n) / SR
                T.add(np.sin(2 * np.pi * hz(m - 12) * tb) * np.exp(-tb * 3), t + i * beat, 0.45)
        t += bar
        k += 1
    return T.finish("savanna-groove", reverb=0.18)


# ---------------------------------------------------------------- mystery
def mystery():
    T = Track(100, 33)
    bpm = 80
    beat = 60 / bpm
    bar = 4 * beat
    t = 0.0
    k = 0
    n = T.n
    tt = np.arange(n) / SR
    drone = (np.sin(2 * np.pi * hz(38) * tt) + 0.5 * np.sin(2 * np.pi * hz(45) * tt + 1)) * (0.6 + 0.4 * np.sin(2 * np.pi * tt / 9))
    T.add(drone, 0, 0.35)
    chords = [[50, 53, 57], [49, 53, 56], [46, 50, 53], [48, 51, 55]]
    while t < T.dur - bar:
        T.add(pad([hz(m) for m in chords[k % 4]], bar * 1.1, bright=4), t, 0.35)
        for s in range(8):
            if k >= 1:
                T.add(noise_hit(T, 0.03, 120), t + s * beat / 2, 0.08 if s % 2 else 0.12, 0.5 if s % 2 else -0.5)  # clock tick
        if k >= 2 and k % 2 == 0:
            T.add(tone_drum(55, decay=4, dur=1.6), t, 0.6)  # deep hit
        if k >= 4:
            for i, m in enumerate([62, 65, 64, 61]):
                T.add(T.ks(hz(m + 12), 2.5, damp=3, decay=0.998), t + i * beat, 0.12, 0.2)
        t += bar
        k += 1
    return T.finish("mystery-pulse", reverb=0.45)


# ---------------------------------------------------------------- uplift
def uplift():
    T = Track(100, 44)
    bpm = 112
    beat = 60 / bpm
    bar = 4 * beat
    prog = [[60, 64, 67], [67, 71, 74], [69, 72, 76], [65, 69, 72]]  # C G Am F
    t = 0.0
    k = 0
    while t < T.dur - bar:
        ch = prog[k % 4]
        T.add(pad([hz(m - 12) for m in ch], bar * 1.05, bright=5), t, 0.28)
        for i in range(16):
            m = ch[i % 3] + (12 if i % 6 >= 3 else 0)
            T.add(T.ks(hz(m), 0.9, damp=1, decay=0.992), t + i * beat / 4, 0.12 + (0.05 if i % 4 == 0 else 0), (-0.35 if i % 2 else 0.35))
        if k >= 2:
            for b in range(4):
                T.add(kick(T), t + b * beat, 0.5)
                if b % 2:
                    T.add(noise_hit(T, 0.2, 20), t + b * beat, 0.24, 0.05)
                T.add(noise_hit(T, 0.05, 80), t + b * beat + beat / 2, 0.08, 0.4)
        nb = int(beat * 1.9 * SR)
        tb = np.arange(nb) / SR
        for b in (0, 2):
            T.add(np.sin(2 * np.pi * hz(ch[0] - 24) * tb) * np.exp(-tb * 1.5), t + b * beat, 0.42)
        t += bar
        k += 1
    return T.finish("uplift", reverb=0.25)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for f in (documentary, savanna, mystery, uplift):
        print(f())
