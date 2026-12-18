"""Speak one short line to a wav file, for testing pronunciations in the editor.

Usage: python say.py <input.json> <out.wav>
input.json: {"voice": "am_michael", "text": "...", "pronunciations": {...}}
"""
import json
import os
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pacing import speak  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.environ.get("STORYMAPS_MODELS", os.path.join(ROOT, "models"))

cfg = json.load(open(sys.argv[1]))
tts = Kokoro(os.path.join(MODELS, "kokoro-v1.0.onnx"), os.path.join(MODELS, "voices-v1.0.bin"))
samples, sr = speak(tts, cfg["text"], cfg.get("voice", "am_michael"), float(cfg.get("speed", 0.92)),
                    cfg.get("pronunciations", {}), float(cfg.get("pauses", 1.0)))
sf.write(sys.argv[2], samples, sr)
