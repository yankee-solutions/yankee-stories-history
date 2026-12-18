"""Narration engine: text -> AI voice (Kokoro, runs locally) -> word-level timings.

Usage: python voice.py <input.json> <out_dir>
input.json: {"voice": "am_michael", "speed": 1.0, "pronunciations": {"Diani": "Diyani", "Nyeri": {"ipa": "ˈɲɛɾi"}},
             "scenes": [{"id": "s1", "text": "..."}]}
Writes <out_dir>/narration.wav and <out_dir>/timing.json:
  {"duration": float, "scenes": [{"id", "start", "end", "words": [{"text", "start", "end"}]}]}
Times are seconds from the start of narration.wav.
"""
import difflib
import json
import os
import re
import sys

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.environ.get("STORYMAPS_MODELS", os.path.join(ROOT, "models"))


def log(msg):
    print(json.dumps({"log": msg}), flush=True)


from pacing import SCENE_PAUSE, speak  # noqa: E402


def norm(w):
    return re.sub(r"[^a-z0-9]", "", w.lower())


def align(script_words, heard):
    """Give every word of the script a time, using what Whisper heard.

    Captions must show the script's own spelling (names like 'Likoni'), so we
    match Whisper's words to the script and interpolate any word it missed.
    """
    a = [norm(w) for w in script_words]
    b = [norm(h["text"]) for h in heard]
    times = [None] * len(script_words)
    sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal" or (tag == "replace" and (i2 - i1) == (j2 - j1)):
            for k in range(i2 - i1):
                times[i1 + k] = (heard[j1 + k]["start"], heard[j1 + k]["end"])
        elif tag == "replace" and j2 > j1:
            # spread the heard span evenly over the script words
            s, e = heard[j1]["start"], heard[j2 - 1]["end"]
            n = i2 - i1
            for k in range(n):
                times[i1 + k] = (s + (e - s) * k / n, s + (e - s) * (k + 1) / n)
    # fill gaps by interpolation between known neighbours
    n = len(times)
    i = 0
    while i < n:
        if times[i] is None:
            j = i
            while j < n and times[j] is None:
                j += 1
            s = times[i - 1][1] if i > 0 else (heard[0]["start"] if heard else 0.0)
            e = times[j][0] if j < n else (heard[-1]["end"] if heard else s + 0.3 * (j - i))
            e = max(e, s + 0.05 * (j - i))
            for k in range(i, j):
                f0, f1 = (k - i) / (j - i), (k - i + 1) / (j - i)
                times[k] = (s + (e - s) * f0, s + (e - s) * f1)
            i = j
        else:
            i += 1
    return [{"text": w, "start": round(t[0], 3), "end": round(t[1], 3)} for w, t in zip(script_words, times)]


def main():
    inp, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    cfg = json.load(open(inp))
    voice = cfg.get("voice", "am_michael")
    speed = float(cfg.get("speed", 0.92))
    pause_scale = float(cfg.get("pauses", 1.0))
    scene_gap = SCENE_PAUSE * pause_scale
    say = cfg.get("pronunciations", {})

    from kokoro_onnx import Kokoro
    from faster_whisper import WhisperModel

    log("Loading voice model")
    tts = Kokoro(os.path.join(MODELS, "kokoro-v1.0.onnx"), os.path.join(MODELS, "voices-v1.0.bin"))
    log("Loading timing model")
    asr = WhisperModel(os.environ.get("STORYMAPS_WHISPER", "base.en"), device="cpu", compute_type="int8")

    chunks, scenes_out, t = [], [], 0.0
    sr_out = 24000
    total = len(cfg["scenes"])
    for idx, sc in enumerate(cfg["scenes"]):
        text = sc["text"].strip()
        log(f"Voicing scene {idx + 1}/{total}")
        if not text:
            scenes_out.append({"id": sc["id"], "start": t, "end": t, "words": []})
            continue
        samples, sr = speak(tts, text, voice, speed, say, pause_scale, seed=idx)
        sr_out = sr
        # Whisper wants 16 kHz mono float32
        n16 = int(len(samples) * 16000 / sr)
        a16 = np.interp(np.linspace(0, len(samples) - 1, n16), np.arange(len(samples)), samples).astype(np.float32)
        segs, _ = asr.transcribe(a16, word_timestamps=True, language="en", beam_size=1)
        heard = [{"text": w.word.strip(), "start": w.start, "end": w.end} for s in segs for w in (s.words or [])]
        words = align(text.split(), heard)
        dur = len(samples) / sr
        for w in words:
            w["start"] = round(w["start"] + t, 3)
            w["end"] = round(min(w["end"], dur) + t, 3)
        scenes_out.append({"id": sc["id"], "start": round(t, 3), "end": round(t + dur, 3), "words": words})
        chunks.append(samples)
        chunks.append(np.zeros(int(sr * scene_gap), dtype=np.float32))
        t += dur + scene_gap

    audio = np.concatenate(chunks) if chunks else np.zeros(1, dtype=np.float32)
    sf.write(os.path.join(out_dir, "narration.wav"), audio, sr_out)
    json.dump({"duration": round(t, 3), "scenes": scenes_out}, open(os.path.join(out_dir, "timing.json"), "w"), indent=1)
    log("Voice done")


if __name__ == "__main__":
    main()
