"""Human pacing for narration.

Kokoro reads a whole paragraph in one breath, which sounds rushed and flat.
A storyteller breathes between sentences, lands a question before moving on,
and lets a big moment sit. So we voice each phrase on its own, trim the
model's own edge silence, and join the phrases with pauses sized to the
punctuation that ended them. A small, repeatable variation in speed keeps
sentences from all having the same rhythm.
"""
import random
import re

import numpy as np

from speech import speech_input

# seconds of silence after a phrase, by how it ended
PAUSE = {
    ".": 0.42,
    "!": 0.50,
    "?": 0.62,
    "…": 0.60,
    ":": 0.30,
    ";": 0.28,
    ",": 0.14,  # a breath between clauses; Kokoro's own comma is very short
    "—": 0.26,
    "": 0.30,
}
SCENE_PAUSE = 0.55  # extra breath when the scene (and the map) changes
ABBREV = {"mr", "mrs", "dr", "st", "c", "ca", "vs", "no", "mt", "ft"}


def split_phrases(text):
    """Split narration into (phrase, ending) pairs at sentence ends and dashes."""
    text = re.sub(r"\s+", " ", text.strip())
    # a dash used as a pause: "Lagos — and then Nairobi" / "Lagos - and"
    text = re.sub(r"\s+[—–-]\s+", " — ", text)
    out, cur = [], []
    for tok in text.split(" "):
        if tok == "—":
            if cur:
                out.append((" ".join(cur), "—"))
                cur = []
            continue
        cur.append(tok)
        m = re.search(r"([.!?…]+)[\"'”’)]*$", tok)
        if m:
            stem = re.sub(r"[^a-z]", "", tok.lower())
            if stem in ABBREV or re.fullmatch(r"[A-Z]\.", tok):
                continue  # "St." or an initial, not a full stop
            end = m.group(1)
            end = "?" if "?" in end else "!" if "!" in end else "…" if ("…" in end or end == "...") else "."
            out.append((" ".join(cur), end))
            cur = []
        elif tok.endswith((":", ";")) and len(cur) > 3:
            out.append((" ".join(cur), tok[-1]))
            cur = []
        elif tok.endswith(",") and len(cur) >= 4 and not re.fullmatch(r"\d[\d,]*,", tok):
            # breathe at a comma only between real clauses, not inside lists
            out.append((" ".join(cur), ","))
            cur = []
    if cur:
        out.append((" ".join(cur), ""))
    # a one-word phrase voiced alone comes out clipped ("taarab" -> "taarabu"):
    # keep it attached to the phrase before when only a soft break separates them
    merged = []
    for phrase, end in out:
        if merged and len(phrase.split()) == 1 and merged[-1][1] in (":", ";", "—", ","):
            merged[-1] = (merged[-1][0] + " " + phrase, end)
        else:
            merged.append((phrase, end))
    return merged


def trim(samples, sr, thresh=0.008, keep=0.04):
    """Cut the model's leading/trailing silence, keeping a short natural tail."""
    if len(samples) == 0:
        return samples
    win = max(1, int(sr * 0.01))
    env = np.convolve(np.abs(samples), np.ones(win) / win, mode="same")
    loud = np.where(env > thresh)[0]
    if len(loud) == 0:
        return samples
    a = max(0, loud[0] - int(sr * keep))
    b = min(len(samples), loud[-1] + int(sr * keep * 2))
    return samples[a:b]


def fade(samples, sr, ms=8):
    n = min(len(samples) // 2, int(sr * ms / 1000))
    if n > 0:
        r = np.linspace(0, 1, n, dtype=np.float32)
        samples[:n] *= r
        samples[-n:] *= r[::-1]
    return samples


def speak(tts, text, voice, speed, say, pause_scale=1.0, seed=0):
    """Voice a block of narration with human pacing. Returns (float32 samples, sr)."""
    rng = random.Random(seed)
    parts, sr = [], 24000
    phrases = split_phrases(text)
    for i, (phrase, end) in enumerate(phrases):
        spoken, is_ph = speech_input(phrase, say, tts.tokenizer)
        # questions a touch slower, other lines vary by a few percent
        jitter = 1.0 + rng.uniform(-0.03, 0.03)
        sp = speed * jitter * (0.96 if end == "?" else 1.0)
        samples, sr = tts.create(spoken, voice=voice, speed=sp, lang="en-us", is_phonemes=is_ph)
        samples = fade(trim(np.asarray(samples, dtype=np.float32), sr), sr)
        parts.append(samples)
        if i < len(phrases) - 1:
            gap = PAUSE.get(end, PAUSE[""]) * pause_scale * (1.0 + rng.uniform(-0.12, 0.12))
            parts.append(np.zeros(int(sr * gap), dtype=np.float32))
    audio = np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)
    return audio, sr
