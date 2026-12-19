"""Find words in a script the voice will probably say wrong, with the best
pronunciation we can find for each: the checked Kenyan names list, then
Wiktionary/Wikipedia, then the local spelling rules.

Usage: python pron_check.py <input.json>
input.json: {"texts": ["..."], "known": ["diani", ...], "cache": "/path/pron-online.json"}
Prints JSON: [{"word", "count", "now", "suggest", "hint", "local", "source", "url"}]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kokoro_onnx.tokenizer import Tokenizer  # noqa: E402

from lexicon import check  # noqa: E402
from lookup import lookup_many  # noqa: E402

cfg = json.load(open(sys.argv[1]))
tk = Tokenizer()
known = {k.lower() for k in cfg.get("known", [])}
names = json.load(open(os.path.join(HERE, "kenya_names.json")))
cache = cfg.get("cache") or os.path.join(HERE, ".pron-online.json")
res = check(cfg["texts"], lambda w: tk.phonemize(w), known, names, lambda ws: lookup_many(ws, cache))
print(json.dumps(res, ensure_ascii=False))
