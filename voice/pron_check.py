"""Find words in a script the voice will probably say wrong.

Usage: python pron_check.py <input.json>
input.json: {"texts": ["..."], "known": ["diani", ...]}
Prints JSON: [{"word", "count", "now", "suggest", "hint", "local"}]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kokoro_onnx.tokenizer import Tokenizer  # noqa: E402

from lexicon import check  # noqa: E402

cfg = json.load(open(sys.argv[1]))
tk = Tokenizer()
known = {k.lower() for k in cfg.get("known", [])}
print(json.dumps(check(cfg["texts"], lambda w: tk.phonemize(w), known), ensure_ascii=False))
