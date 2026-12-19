"""Turn narration text into what the voice reads.

Pronunciation list entries are either
  "Diani": "Diyani"                      a respelling the voice reads as English, or
  "Nyeri": {"ipa": "ˈɲɛɾi", "hint": ...}  exact phonemes (from the local rules in lexicon.py).
Captions always keep the real spelling; only the audio changes.
"""
import re


def apply_pronunciations(text, say):
    """Swap names for spellings the voice pronounces correctly (captions keep the real spelling)."""
    for word, spoken in sorted(say.items(), key=lambda kv: -len(kv[0])):
        if word.strip() and spoken.strip():
            text = re.sub(r"(?<!\w)" + re.escape(word) + r"(?!\w)", spoken, text, flags=re.IGNORECASE)
    return text


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def two_digits(n):
    if n < 20:
        return ONES[n]
    return TENS[n // 10] + ("" if n % 10 == 0 else "-" + ONES[n % 10])


def say_year(m):
    y = int(m.group(0))
    hi, lo = divmod(y, 100)
    if y % 1000 < 10 and y >= 2000:  # 2000-2009: "two thousand and five"
        return "two thousand" + ("" if lo == 0 else " and " + ONES[lo])
    return two_digits(hi) + " " + ("hundred" if lo == 0 else ("oh " + ONES[lo] if lo < 10 else two_digits(lo)))


def say_money(m):
    cur, whole, cents, scale = m.group(1), m.group(2), m.group(3), m.group(4)
    unit = {"$": "dollars", "£": "pounds", "€": "euros"}.get(cur.strip(), "shillings")
    out = whole + (f" {scale}" if scale else "") + f" {unit}"
    if cents and int(cents):
        out += f" {int(cents)}"
    return out


def normalise_numbers(text):
    """Read years and money the way people say them ("2019" -> "twenty nineteen", "$14.50" -> "14 dollars 50")."""
    # 4-digit years 1100-2099, not part of a bigger number like 300,000 or 1,200
    text = re.sub(r"(?<![\d,.$£€])(1[1-9]\d\d|20\d\d)(?!\d|[.,]\d)", say_year, text)
    text = re.sub(r"(\$|£|€|KSh\s?|Ksh\s?)(\d[\d,]*)(?:\.(\d{2}))?(?:\s(thousand|million|billion))?", say_money, text)
    return text



def speech_input(text, prons, tokenizer):
    """Return (input, is_phonemes) for Kokoro's create()."""
    respell = {w: v for w, v in prons.items() if isinstance(v, str)}
    ipa = {w.lower(): v["ipa"] for w, v in prons.items() if isinstance(v, dict) and v.get("ipa")}
    # typed respellings ("NYAN-za") are read with the Swahili letter rules
    for w, v in prons.items():
        if isinstance(v, dict) and not v.get("ipa") and v.get("hint"):
            from lexicon import hint_ipa
            ipa[w.lower()] = hint_ipa(v["hint"])
    text = normalise_numbers(apply_pronunciations(text, respell))
    if not ipa:
        return text, False
    pat = re.compile(r"(?<!\w)(" + "|".join(re.escape(w) for w in sorted(ipa, key=len, reverse=True)) +
                     r")(['’]s)?(?!\w)", re.IGNORECASE)
    if not pat.search(text):
        return text, False
    out, last = [], 0
    for m in pat.finditer(text):
        chunk = text[last:m.start()]
        if chunk.strip():
            out.append(tokenizer.phonemize(chunk))
        out.append(ipa[m.group(1).lower()] + ("z" if m.group(2) else ""))
        last = m.end()
    if text[last:].strip():
        out.append(tokenizer.phonemize(text[last:]))
    ph = " ".join(p.strip() for p in out if p.strip())
    ph = re.sub(r"\s+([,.!?;:…])", r"\1", ph)
    return re.sub(r"\s+", " ", ph).strip(), True
