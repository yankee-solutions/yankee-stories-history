"""Narration with ElevenLabs instead of the free local voice.

Same input and output as voice.py, so the rest of the app doesn't care which
narrator made the audio:

Usage: python eleven.py <input.json> <out_dir>
input.json: {"elVoice": "<voice_id>", "elModel": "eleven_multilingual_v2", "speed": 0.85,
             "pauses": 1.3, "pronunciations": {...}, "scenes": [{"id", "text"}]}
Writes <out_dir>/narration.wav and <out_dir>/timing.json (see voice.py).

Or speak one line (the editor's ▶ buttons):
  python eleven.py --say <input.json> <out.wav>   input: {"elVoice", "elModel", "text", "pronunciations"}

Needs ELEVENLABS_API_KEY. ElevenLabs returns the time of every character, so
no speech recognition is needed for captions. Pronunciations: ElevenLabs reads
text, so names go to it as respellings ("Kee-soo-moo") built from the same list
the free voice uses. Exits with code 3 when the account is out of credits, so
the server can fall back to the free voice.
"""
import base64
import json
import os
import re
import sys
import urllib.error
import urllib.request

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lexicon import ipa_hint  # noqa: E402
from pacing import SCENE_PAUSE  # noqa: E402
from speech import normalise_numbers  # noqa: E402
from voice import align  # noqa: E402

API = "https://api.elevenlabs.io"
SR = 24000
OUT_OF_CREDITS = 3


def log(msg):
    print(json.dumps({"log": msg}), flush=True)


class Quota(Exception):
    pass


def _request(path, body):
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not key:
        raise RuntimeError("ElevenLabs is not set up: add the ELEVENLABS_API_KEY secret.")
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"xi-api-key": key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf8", "replace")[:500]
        if e.code in (401, 402, 429) and re.search(r"quota|credit|limit", detail, re.I):
            raise Quota(detail) from e
        raise RuntimeError(f"ElevenLabs error {e.code}: {detail}") from e


# ---- names: our pronunciation list -> respellings ElevenLabs reads well ----

_OPEN = {"a": "ah", "e": "eh", "i": "ee", "o": "oh", "u": "oo"}


def respell(hint: str) -> str:
    """"ki-SU-mu" -> "Kee-soo-moo": Swahili vowels written the English way."""
    out = []
    for syl in re.split(r"[-\s]+", hint.strip()):
        if not syl:
            continue
        loud = syl.isupper() and len(syl) > 1
        s = syl.lower()
        if not re.search(r"(ah|eh|ee|oh|oo|ai|au|aa)", s):
            # a syllable ending in a vowel: spell the vowel out ("su" -> "soo")
            s = re.sub(r"([aeiou])$", lambda m: _OPEN[m.group(1)], s)
            # "nyan" -> "nyahn": a closed "a" is still the Swahili ah
            s = re.sub(r"a(?=[^aeiouh]+$)", "ah", s)
        out.append(s)  # no capitals: ElevenLabs may spell them out as letters
    word = "-".join(out)
    return word[:1].upper() + word[1:] if word and not word[0].isupper() else word


SWAHILI_MODELS = ("eleven_v4", "eleven_v3")  # the others don't speak Swahili


def english(cfg):
    return (cfg.get("language") or "en") == "en"


def model_for(cfg):
    m = cfg.get("elModel") or "eleven_multilingual_v2"
    return m if english(cfg) or m in SWAHILI_MODELS else "eleven_v4"


def spoken_text(text, prons, cfg=None):
    """The narration as ElevenLabs should read it: numbers said the way people say them, names respelled.
    Kiswahili / Sheng / mixed stories go as written: the model reads Swahili names and numbers itself."""
    if cfg is not None and not english(cfg):
        return text
    text = normalise_numbers(text)
    for word, v in sorted(prons.items(), key=lambda kv: -len(kv[0])):
        if isinstance(v, str):
            say = v
        elif isinstance(v, dict) and (v.get("hint") or v.get("ipa")):
            say = respell(v.get("hint") or ipa_hint(v["ipa"]))
        else:
            continue
        text = re.sub(r"(?<!\w)" + re.escape(word) + r"(?!\w)", say, text, flags=re.IGNORECASE)
    return text


def synth(text, cfg, prev="", nxt=""):
    """One request: returns (float samples at 24 kHz, [{text, start, end}] spoken words)."""
    speed = float(cfg.get("elSpeed") or 0.95)
    body = {
        "text": text,
        "model_id": model_for(cfg),
        "voice_settings": {"stability": 0.45, "similarity_boost": 0.75, "style": 0.15, "speed": max(0.7, min(1.2, speed))},
    }
    if cfg.get("speechCode"):
        body["language_code"] = cfg["speechCode"]
    if prev:
        body["previous_text"] = prev
    if nxt:
        body["next_text"] = nxt
    r = _request(f"/v1/text-to-speech/{cfg['elVoice']}/with-timestamps?output_format=pcm_{SR}", body)
    pcm = np.frombuffer(base64.b64decode(r["audio_base64"]), dtype="<i2").astype(np.float32) / 32768.0
    al = r.get("alignment") or r.get("normalized_alignment") or {}
    words, cur, start, end = [], "", None, 0.0
    for ch, s, e in zip(al.get("characters", []), al.get("character_start_times_seconds", []),
                        al.get("character_end_times_seconds", [])):
        if ch.isspace():
            if cur:
                words.append({"text": cur, "start": start, "end": end})
            cur, start = "", None
            continue
        if start is None:
            start = s
        cur += ch
        end = e
    if cur:
        words.append({"text": cur, "start": start, "end": end})
    return pcm, words


def main():
    inp, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    cfg = json.load(open(inp))
    prons = cfg.get("pronunciations", {})
    gap = SCENE_PAUSE * float(cfg.get("pauses", 1.0))
    if not english(cfg) and model_for(cfg) != (cfg.get("elModel") or "eleven_multilingual_v2"):
        log("Using Eleven v4: the other ElevenLabs models don't speak Swahili")
    scenes = cfg["scenes"]
    spoken = [spoken_text(sc["text"].strip(), prons, cfg) for sc in scenes]
    chunks, out, t = [], [], 0.0
    for i, sc in enumerate(scenes):
        text = sc["text"].strip()
        log(f"Voicing scene {i + 1}/{len(scenes)} with ElevenLabs")
        if not text:
            out.append({"id": sc["id"], "start": round(t, 3), "end": round(t, 3), "words": []})
            continue
        pcm, heard = synth(spoken[i], cfg, prev=spoken[i - 1] if i else "", nxt=spoken[i + 1] if i + 1 < len(scenes) else "")
        dur = len(pcm) / SR
        # captions keep the script's own spelling: match the spoken words back to it
        words = align(text.split(), heard)
        for w in words:
            w["start"] = round(w["start"] + t, 3)
            w["end"] = round(min(w["end"], dur) + t, 3)
        out.append({"id": sc["id"], "start": round(t, 3), "end": round(t + dur, 3), "words": words})
        chunks += [pcm, np.zeros(int(SR * gap), dtype=np.float32)]
        t += dur + gap
    audio = np.concatenate(chunks) if chunks else np.zeros(1, dtype=np.float32)
    sf.write(os.path.join(out_dir, "narration.wav"), audio, SR)
    json.dump({"duration": round(t, 3), "scenes": out}, open(os.path.join(out_dir, "timing.json"), "w"), indent=1)
    log("Voice done")


def say():
    cfg = json.load(open(sys.argv[2]))
    pcm, _ = synth(spoken_text(cfg["text"], cfg.get("pronunciations", {}), cfg), cfg)
    sf.write(sys.argv[3], pcm, SR)


if __name__ == "__main__":
    try:
        say() if sys.argv[1] == "--say" else main()
    except Quota as e:
        print(json.dumps({"log": "ElevenLabs credits used up: " + str(e)[:200]}), flush=True)
        sys.exit(OUT_OF_CREDITS)
