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
    ("ng'", "ŋ"), ("ng’", "ŋ"), ("ny", "ɲ"), ("ch", "tʃ"), ("sh", "ʃ"), ("th", "θ"),
    ("dh", "ð"), ("gh", "ɣ"), ("kh", "h"), ("ph", "f"), ("ng", "ŋɡ"),
    ("j", "dʒ"), ("y", "j"), ("r", "ɹ"), ("c", "k"), ("q", "k"), ("x", "ks"), ("g", "ɡ"),
    ("b", "b"), ("d", "d"), ("f", "f"), ("h", "h"), ("k", "k"), ("l", "l"), ("m", "m"),
    ("n", "n"), ("p", "p"), ("s", "s"), ("t", "t"), ("v", "v"), ("w", "w"), ("z", "z"),
]
# phoneme for a vowel: (unstressed, stressed)
VOW = {"a": ("ɑ", "ɑː"), "e": ("ɛ", "ɛ"), "i": ("i", "iː"), "o": ("oʊ", "oʊ"), "u": ("u", "uː")}
# how a vowel is shown to people in the hint
DIPS = {"ai": "aɪ", "au": "aʊ", "oi": "ɔɪ", "ou": "oʊ"}
HINT_V = {"a": "a", "e": "eh", "i": "i", "o": "o", "u": "u"}
HINT_C = {"ŋ": "ng", "ɲ": "ny", "nj": "ny", "tʃ": "ch", "ʃ": "sh", "θ": "th", "ð": "dh", "ɣ": "gh",
          "ŋɡ": "ng", "dʒ": "j", "j": "y", "ɹ": "r", "ɡ": "g", "ks": "x"}

# letters of any alphabet (Labouchère, Pétain), with an apostrophe inside (Ng'ang'a)
WORD_RE = re.compile(r"[^\W\d_](?:[^\W\d_]|['’])*[^\W\d_]|[^\W\d_]")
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
    # "ai", "au", "oi" are said as one sound (MAA-sai, NAI-ro-bi -> nai-RO-bi, RAI-la)
    dip = []
    for s_ in sylls:
        if dip and s_["v"] in ("i", "u") and not s_["on"] and dip[-1]["v"] in ("a", "o") \
                and not dip[-1]["coda"] and not dip[-1].get("dip"):
            dip[-1]["dip"] = dip[-1]["v"] + s_["v"]
            dip[-1]["coda"] = s_["coda"]
        else:
            dip.append(dict(s_))
    sylls = dip
    # Swahili stress: second-to-last vowel, counting each vowel of a pair
    # (ha-ra-MBE-e, ta-A-rab). Syllables without a vowel (the m of Mtwapa) don't count.
    voiced0 = [k for k, s in enumerate(sylls) if s["v"]] or [0]
    stress0 = voiced0[-2] if len(voiced0) >= 2 else voiced0[-1]
    # then a doubled vowel (taarab, mzee, harambee) becomes one long syllable,
    # stressed if either half was
    merged, idx = [], []
    for k, s in enumerate(sylls):
        if merged and s["v"] and not s["on"] and merged[-1]["v"] == s["v"] and not merged[-1]["coda"] \
                and not merged[-1].get("dip"):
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
            if s.get("dip"):
                ph = DIPS[s["dip"]]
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
        if s.get("dip"):
            hv = s["dip"]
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


def _compound(word: str) -> bool:
    """Two everyday English words joined (Whitehouse, Westgate, Riverside)."""
    w = word.lower()
    return any(zipf_frequency(w[:i], "en") >= 3.5 and zipf_frequency(w[i:], "en") >= 3.5
               for i in range(3, len(w) - 2))


def candidate(word: str) -> bool:
    if len(word) < 3:
        return False
    if _compound(word):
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


def check(texts, english_ipa, known, names=None, online=None):
    """Find words in `texts` the voice is likely to say wrong.

    english_ipa(word) -> how the voice reads it today.
    known: words already in the pronunciation list or marked as fine (lowercase).
    names: {word: respelling} checked list of Kenyan names.
    online(words) -> {word: (ipa, source, url) or None} from dictionaries.
    Returns [{word, count, now, suggest, hint, local, source, url}].
    """
    names = {k.lower(): v for k, v in (names or {}).items() if not k.startswith("_")}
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
            listed = names.get(key)
            if not listed and not candidate(w):
                continue
            now = english_ipa(w)
            local = looks_local(w)
            if listed:
                ipa, hint, source = hint_ipa(listed), listed, "list"
            else:
                (ipa, hint), source = local_ipa(w), "rules"
            if (local or listed) and _close(now, ipa):
                continue
            seen[key] = {"word": w, "count": 1, "now": now, "suggest": ipa, "hint": hint, "local": local,
                         "source": source, "url": ""}
    # names not in the list: ask the dictionaries
    ask = [r["word"] for r in seen.values() if r["source"] == "rules"]
    if online and ask:
        found = online(ask)
        for r in seen.values():
            hit = found.get(r["word"])
            if not hit:
                continue
            ipa = from_dictionary_ipa(hit[0])
            if not ipa:
                continue
            if _close(r["now"], ipa):
                r["drop"] = True  # the dictionary agrees with how the voice says it already
                continue
            r.update(suggest=ipa, hint=ipa_hint(ipa), source=hit[1], url=hit[2], dict_ipa=hit[0])
    return [r for r in seen.values() if not r.get("drop")]


# ---- typed respellings ("NYAHN-za", "MAA-sai") ----------------------------------

_RESPELL = [("ee", "i"), ("oo", "u"), ("eh", "e"), ("oh", "o"), ("ah", "a"), ("ay", "ei"), ("igh", "ai"), ("uh", "a")]
NUCLEI = [("aa", "ɑː"), ("ai", "aɪ"), ("au", "aʊ"), ("oi", "ɔɪ"), ("ei", "eɪ"), ("ou", "oʊ"),
          ("ii", "iː"), ("uu", "uː"), ("a", None), ("e", None), ("i", None), ("o", None), ("u", None)]


def hint_ipa(hint: str) -> str:
    """Phonemes for a respelling a person typed: syllables split by "-" or spaces, the
    loud syllable in CAPITALS, letters read the Swahili way (a=ah, e=eh, i=ee, o=oh,
    u=oo; "ah", "eh", "ee", "oh", "oo" also work). Without dashes the whole word goes
    through the local rules."""
    hint = hint.strip()
    parts = [p for p in re.split(r"[-\s·.]+", hint) if p]
    if len(parts) <= 1:
        return local_ipa(_respell(hint))[0]
    caps = [k for k, p in enumerate(parts) if p.isupper() and any(c.isalpha() for c in p)]
    vowel_parts = [k for k, p in enumerate(parts) if re.search(r"[aeiouy]", p.lower())]
    stress = caps[0] if len(caps) == 1 else (vowel_parts[-2] if len(vowel_parts) >= 2 else 0)
    out = []
    for k, p in enumerate(parts):
        w = _respell(_plain(p))
        on, i = [], 0
        ph = ""
        while i < len(w):
            for sp, ipa in NUCLEI:
                if w.startswith(sp, i):
                    ph = ipa or VOW[sp][1 if k == stress else 0]
                    i += len(sp)
                    break
            else:
                for sp, c in CONS:
                    if w.startswith(sp, i):
                        on.append(c)
                        i += len(sp)
                        break
                else:
                    i += 1
                continue
            break
        coda = "".join(c for _, c, _ in [u for u in _units(w[i:]) if u[0] == "C"])
        mark = "ˈ" if k == stress else ""
        out.append("".join(on) + mark + ph + coda)
    return "".join(out)


def _respell(w: str) -> str:
    w = w.lower()
    for a, b in _RESPELL:
        w = re.sub(a + "(?![aeiou])" if a.endswith("h") else a, b, w)
    return w


# ---- IPA from dictionaries (Wiktionary, Wikipedia) -> the voice's symbols ----------

_IPA_MAP = [("əʊ", "oʊ"), ("ʊəɹ", "ʊɹ"), ("ʊə", "ʊɹ"), ("ɪə", "ɪɹ"), ("eə", "ɛɹ"), ("ɓ", "b"), ("ɗ", "d"), ("ʄ", "ɟ"), ("ɠ", "ɡ"), ("g", "ɡ"), ("ⁿ", "n"), ("ᵐ", "m"), ("ᵑ", "ŋ"),
            ("r", "ɹ"), ("ɾ", "ɹ"), ("ʀ", "ɹ"), ("ɫ", "l"), ("ʧ", "tʃ"), ("ʤ", "dʒ"), ("ɝ", "ɜɹ"),
            ("ɐ", "ə"), ("ᵻ", "ɪ"), ("ʉ", "u"), ("ɵ", "ə"), ("ɘ", "ə"), ("ɯ", "u"), ("ʲ", "")]
_VOC = set(" !\"(),.:;?AIOQSTWYabcdefhijklmnopqrstuvwxyzæçðøŋœɐɑɒɔɕɖəɚɛɜɟɡɣɤɥɨɪɯɰɲɳɴɸɹɻɽɾʁʂʃʈʊʋʌʎʒʔʝʣʤʥʦʧʨʰʲˈˌː̃βθχᵊᵝᵻ")
_IPA_V = "aeiouæɑɒɔəɚɛɜɪʊʌyøœɨ"


def from_dictionary_ipa(ipa: str) -> str:
    """Clean an IPA transcription for the voice: first variant only, no brackets,
    tone marks or syllable dots, symbols mapped to ones the voice knows, and the
    stress mark moved to just before the vowel (how the voice expects it)."""
    ipa = ipa.strip().strip("/[]")
    ipa = re.split(r"\s*(?:,|~|;|/\s*/|\]\s*\[|\bor\b)\s*", ipa)[0].strip("/[] ")
    ipa = unicodedata.normalize("NFD", ipa)
    ipa = "".join(c for c in ipa if not unicodedata.combining(c) or c == "\u0303")
    ipa = re.sub(r"[.‿()\u02e5-\u02e9ꜜꜛ↗↘]", "", ipa)
    for a, b in _IPA_MAP:
        ipa = ipa.replace(a, b)
    # bare vowels in a dictionary transcription: Swahili/plain e, o, a sound like these
    ipa = re.sub(r"e(?![ɪəː])", "ɛ", ipa)
    ipa = re.sub(r"o(?![ʊː])", "oʊ", ipa)
    ipa = re.sub(r"a(?![ɪʊː])", "ɑ", ipa)
    ipa = ipa.replace("ˌ", "")
    # stress before the vowel
    out, pend = [], False
    for c in ipa:
        if c == "ˈ":
            pend = True
            continue
        if pend and c in _IPA_V:
            out.append("ˈ")
            pend = False
        out.append(c)
    ipa = "".join(c for c in "".join(out) if c in _VOC).replace(" ", "")
    # Swahili dictionaries often leave stress out: put it on the second-to-last vowel
    if "ˈ" not in ipa:
        vs = [m.start() for m in re.finditer("[" + _IPA_V + "]+", ipa)]
        if len(vs) >= 2:
            ipa = ipa[:vs[-2]] + "ˈ" + ipa[vs[-2]:]
    return ipa


_HINT_IPA = [("tʃ", "ch"), ("dʒ", "j"), ("ʃ", "sh"), ("ʒ", "zh"), ("θ", "th"), ("ð", "dh"), ("ŋɡ", "ng"), ("ŋ", "ng"),
             ("ɲ", "ny"), ("ɟ", "j"), ("ɣ", "gh"), ("ɹ", "r"), ("ɡ", "g"), ("j", "y"),
             ("aɪ", "ai"), ("aʊ", "au"), ("ɔɪ", "oi"), ("eɪ", "ay"), ("oʊ", "oh"), ("ɑː", "ah"), ("iː", "ee"),
             ("uː", "oo"), ("ɜː", "ur"), ("ɔː", "aw"), ("ɑ", "a"), ("æ", "a"), ("ɛ", "eh"), ("ɪ", "i"),
             ("ɒ", "o"), ("ɔ", "o"), ("ʊ", "u"), ("ʌ", "u"), ("ə", "a"), ("ɚ", "er"), ("ɜ", "ur"), ("ː", "")]


_HINT_IPA += [("ʊə", "oo"), ("əʊ", "oh"), ("ɪə", "eer"), ("eə", "air")]
_HINT_RE = re.compile("|".join(re.escape(a) for a, _ in sorted(_HINT_IPA, key=lambda x: -len(x[0]))))


def ipa_hint(ipa: str) -> str:
    """A rough people-readable respelling of phonemes ("ɲˈɑnzɑ" -> "NYAHN-za")."""
    s = ipa
    # syllables: break before the consonant that starts each later vowel group
    groups = re.findall(r"[^" + _IPA_V + r"ˈ]*ˈ?[" + _IPA_V + r"ːɪʊ]+(?:[^" + _IPA_V + r"ˈ]*$)?", s)
    if not groups:
        return ipa
    sy = []
    for k, g in enumerate(groups):
        if k and len(re.match(r"[^" + _IPA_V + r"ˈ]*", g).group(0)) > 1:
            # move all but the last consonant to the syllable before
            m = re.match(r"([^" + _IPA_V + r"ˈ]*)([^" + _IPA_V + r"ˈ])(.*)", g)
            if m and m.group(1) not in ("t", "d"):
                sy[-1] += m.group(1)
                g = m.group(2) + m.group(3)
        sy.append(g)
    out = []
    for g in sy:
        loud = "ˈ" in g
        h = g.replace("ˈ", "")
        h = _HINT_RE.sub(lambda m: dict(_HINT_IPA)[m.group(0)], h)
        out.append(h.upper() if loud and len(sy) > 1 else h)
    return "-".join(out)
