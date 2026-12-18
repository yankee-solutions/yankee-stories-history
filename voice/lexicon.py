"""Local pronunciation helper.

The voice is an American-English model: it reads Kenyan names with English
spelling rules ("Nyeri" -> NIGH-ree, "Kibera" -> KYE-bra). Swahili and most
Kenyan languages are spelled the way they sound, so a few rules give a good
reading for almost any local word:

  a = ah, e = eh, i = ee, o = oh, u = oo; ny, ng', ch, dh, th, gh as in Swahili;
  stress on the second-to-last syllable.

This module
  * turns a word into phonemes the voice can read (`local_ipa`) plus a
    readable hint for people ("ki-BEH-ra"),
  * finds the words in a script the voice is likely to get wrong (`check`).
"""
import re
import unicodedata

from wordfreq import zipf_frequency

# longest first; (spelling, phoneme)
CONS = [
    ("ng'", "ŋ"), ("ng’", "ŋ"), ("ny", "nj"), ("ch", "tʃ"), ("sh", "ʃ"), ("th", "θ"),
    ("dh", "ð"), ("gh", "ɣ"), ("kh", "h"), ("ph", "f"), ("ng", "ŋɡ"),
    ("j", "dʒ"), ("y", "j"), ("r", "ɹ"), ("c", "k"), ("q", "k"), ("x", "ks"), ("g", "ɡ"),
    ("b", "b"), ("d", "d"), ("f", "f"), ("h", "h"), ("k", "k"), ("l", "l"), ("m", "m"),
    ("n", "n"), ("p", "p"), ("s", "s"), ("t", "t"), ("v", "v"), ("w", "w"), ("z", "z"),
]
# phoneme for a vowel: (unstressed, stressed)
VOW = {"a": ("ɑ", "ɑː"), "e": ("ɛ", "ɛ"), "i": ("i", "iː"), "o": ("oʊ", "oʊ"), "u": ("u", "uː")}
# how a vowel is shown to people in the hint
HINT_V = {"a": "a", "e": "eh", "i": "i", "o": "o", "u": "u"}
HINT_C = {"ŋ": "ng", "nj": "ny", "tʃ": "ch", "ʃ": "sh", "θ": "th", "ð": "dh", "ɣ": "gh",
          "ŋɡ": "ng", "dʒ": "j", "j": "y", "ɹ": "r", "ɡ": "g", "ks": "x"}

WORD_RE = re.compile(r"[A-Za-z][A-Za-z'’]*[A-Za-z]|[A-Za-z]")
VOWELS = "aeiou"


def _plain(word: str) -> str:
    w = unicodedata.normalize("NFKD", word)
    return "".join(c for c in w if not unicodedata.combining(c)).lower().replace("’", "'")


def _units(w: str):
    """Split a word into ('C', phoneme, spelling) / ('V', letter) units."""
    out, i = [], 0
    while i < len(w):
        ch = w[i]
        if ch in VOWELS:
            out.append(("V", ch))
            i += 1
            continue
        if ch == "'":
            i += 1
            continue
        for sp, ph in CONS:
            if w.startswith(sp, i):
                # a doubled consonant (Kenyatta, Malindi's "ll") is said once
                if out and out[-1][0] == "C" and out[-1][2] == sp:
                    pass
                else:
                    out.append(("C", ph, sp))
                i += len(sp)
                break
        else:
            i += 1  # unknown character: skip
    return out


def _syllables(units):
    """Group units into syllables. Each vowel is a nucleus; consonants before it
    (and after the previous vowel) form its onset, except that only the last
    consonant (plus a w/y glide) starts the syllable when there is a cluster.
    A word-initial m/n before a consonant (Mtwapa, Ndia) is its own syllable."""
    sylls, cur = [], []
    i = 0
    # syllabic m/n at the start
    if len(units) > 1 and units[0][0] == "C" and units[0][1] in ("m", "n") and units[1][0] == "C" \
            and units[1][1] not in ("j", "w"):
        sylls.append({"on": [units[0]], "v": None, "coda": []})
        i = 1
    pending = []
    while i < len(units):
        u = units[i]
        if u[0] == "C":
            pending.append(u)
        else:
            # split the consonants between this vowel and the previous one
            if sylls and pending:
                keep = 1
                if len(pending) >= 2 and pending[-1][1] in ("w", "j"):
                    keep = 2
                # nasal + stop clusters (mb, nd, nj, nz) start the syllable together
                if len(pending) - keep >= 1 and pending[-keep - 1][1] in ("m", "n") and \
                        pending[-keep][1] in ("b", "d", "dʒ", "z", "ɡ", "v"):
                    keep += 1
                sylls[-1]["coda"] += pending[: len(pending) - keep]
                pending = pending[len(pending) - keep:]
            sylls.append({"on": pending, "v": u[1], "coda": []})
            pending = []
        i += 1
    if pending:
        if sylls:
            sylls[-1]["coda"] += pending
        else:
            sylls.append({"on": pending, "v": None, "coda": []})
    return sylls


def local_ipa(word: str):
    """Return (phonemes, hint) for reading `word` with Swahili/Kenyan rules."""
    w = _plain(word)
    sylls = _syllables(_units(w))
    if not sylls:
        return "", word
    # Swahili stress: second-to-last vowel, counting each vowel of a pair
    # (ha-ra-MBE-e, ta-A-rab). Syllables without a vowel (the m of Mtwapa) don't count.
    voiced0 = [k for k, s in enumerate(sylls) if s["v"]] or [0]
    stress0 = voiced0[-2] if len(voiced0) >= 2 else voiced0[-1]
    # then a doubled vowel (taarab, mzee, harambee) becomes one long syllable,
    # stressed if either half was
    merged, idx = [], []
    for k, s in enumerate(sylls):
        if merged and s["v"] and not s["on"] and merged[-1]["v"] == s["v"] and not merged[-1]["coda"]:
            merged[-1]["long"] = True
            merged[-1]["coda"] = s["coda"]
        else:
            merged.append(s)
        idx.append(len(merged) - 1)
    sylls = merged
    stress = idx[stress0]
    voiced = [k for k, s in enumerate(sylls) if s["v"]] or [0]
    multi = len(sylls) > 1
    ipa, hint = [], []
    for k, s in enumerate(sylls):
        on = "".join(u[1] for u in s["on"])
        coda = "".join(u[1] for u in s["coda"])
        v = s["v"]
        if v:
            last = k == len(sylls) - 1
            ph = VOW[v][1 if k == stress else 0]
            if v == "e" and last and not coda:
                ph = "eɪ"
            if s.get("long"):
                ph = {"a": "ɑː", "e": "ɛː", "i": "iː", "o": "oʊ", "u": "uː"}[v]
        else:
            ph = ""
        mark = "ˈ" if k == stress and multi else ""
        # the voice expects the stress mark right before the vowel, as espeak writes it
        ipa.append(on + mark + ph + coda)
        # readable hint: KI-be-ra style, with nasals said at the end of the
        # syllable before (bam-BU-ri, ma-LIN-di), and "ai"/"au" joined (MAA-sai)
        on_h = [HINT_C.get(u[1], u[2]) for u in s["on"]]
        hv = (HINT_V.get(v, v) if v else "")
        if k == stress and v == "a":
            hv = "ah"
        if k == stress and v == "o":
            hv = "oh"
        if s.get("long"):
            hv = {"a": "aa", "e": "eh", "i": "ee", "o": "oh", "u": "oo"}[v]
        h = "".join(on_h) + hv + "".join(HINT_C.get(u[1], u[2]) for u in s["coda"])
        if hint and s["on"] and s["on"][0][1] in ("m", "n") and len(s["on"]) > 1 and sylls[k - 1]["v"]:
            hint[-1] += on_h[0].upper() if hint[-1].isupper() else on_h[0]
            h = h[len(on_h[0]):]
        elif hint and s["on"] and s["on"][0][1] == "ŋɡ" and sylls[k - 1]["v"]:
            hint[-1] += "N" if hint[-1].isupper() else "n"
            h = "g" + h[2:]
        if hint and not s["on"] and v in ("i", "u") and sylls[k - 1]["v"] == "a" and k != stress:
            if (k - 1) == stress:
                hint[-1] = re.sub("AH$", "A", hint[-1]) + hv.upper()
            else:
                hint[-1] += hv
            continue
        hint.append(h.upper() if k == stress and multi else h)
    return "".join(ipa), "-".join(hint)


def looks_local(word: str) -> bool:
    """Spelled like a Bantu word: every syllable ends in a vowel (allowing a
    starting m/n and ng/ng' clusters)."""
    w = _plain(word)
    if not re.fullmatch(r"[a-z']+", w) or w[-1] not in VOWELS:
        return False
    sylls = _syllables(_units(w))
    for k, s in enumerate(sylls):
        if s["coda"]:
            return False
        if len(s["on"]) > 3:
            return False
    return True


_NORM = [("ː", ""), ("ˈ", "'"), ("ˌ", ""), ("ɑ", "a"), ("æ", "a"), ("ɐ", "a"), ("ə", "a"), ("ʌ", "a"),
         ("ɚ", "ar"), ("ɜ", "a"), ("eɪ", "e"), ("ɛ", "e"), ("ɪ", "i"), ("aɪ", "ai"), ("oʊ", "o"),
         ("ɔ", "o"), ("ɒ", "o"), ("ʊ", "u"), ("ɹɹ", "r"), ("ɹ", "r"), ("ɾ", "r"), ("ɡ", "g"),
         ]


def _norm(ipa: str) -> str:
    for a, b in _NORM:
        ipa = ipa.replace(a, b)
    return ipa


def _close(a: str, b: str) -> bool:
    """Do two phoneme strings sound about the same (same vowels and stress)?"""
    na, nb = _norm(a), _norm(b)
    if na == nb:
        return True
    # same sounds and the stress before the same vowel count
    sa, sb = na.replace("'", ""), nb.replace("'", "")
    if sa != sb:
        return False
    va = len(re.findall(r"[aeiou]+", na.split("'")[0])) if "'" in na else 0
    vb = len(re.findall(r"[aeiou]+", nb.split("'")[0])) if "'" in nb else 0
    return va == vb


def candidate(word: str) -> bool:
    if len(word) < 3:
        return False
    z = zipf_frequency(word.lower(), "en")
    cap = word[0].isupper()
    if looks_local(word):
        return z < (3.3 if cap else 2.2)
    # Swahili/Arabic spellings English doesn't use: taarab, qanun, Ikhwani, dhow
    if z < 2.2 and re.search(r"aa|ii|uu|q(?!u)|kh|gh(?!t)|^dh|^ng|^mb|^nd", _plain(word)):
        return True
    # other names the dictionary hardly knows (Kipchoge, Poignonnec)
    return cap and (z < 1.0 or (z < 2.6 and _plain(word)[-1] in VOWELS))


def check(texts, english_ipa, known):
    """Find words in `texts` the voice is likely to say wrong.

    english_ipa(word) -> how the voice reads it today.
    known: words already in the pronunciation list or marked as fine (lowercase).
    Returns [{word, count, now, suggest, hint, local}].
    """
    seen = {}
    for t in texts:
        for m in WORD_RE.finditer(t):
            w = re.sub(r"['’]s$", "", m.group(0))
            key = w.lower()
            if key in known:
                continue
            if key in seen:
                seen[key]["count"] += 1
                continue
            if not candidate(w):
                continue
            now = english_ipa(w)
            local = looks_local(w)
            ipa, hint = local_ipa(w)
            if local and _close(now, ipa):
                continue
            seen[key] = {"word": w, "count": 1, "now": now, "suggest": ipa, "hint": hint, "local": local}
    return list(seen.values())
