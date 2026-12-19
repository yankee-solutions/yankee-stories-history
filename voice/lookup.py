"""Find how a name is really said, from public dictionaries.

  1. Wiktionary: the Swahili entry first, then English.
  2. Wikipedia: the pronunciation in the first lines of the article about the
     word (tries "Word", "Word, Kenya", "Word County", "Word Province").

Results (and misses) are cached in a JSON file so each word is looked up once.
"""
import html
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = "StoryMaps-pronunciation-lookup/1.0 (map story video tool)"
MISS_TTL = 7 * 86400


def _get(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def _ipa_spans(fragment):
    out = []
    for m in re.finditer(r'<span[^>]*class="[^"]*\bIPA\b[^"]*"[^>]*>(.*?)</span>', fragment, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
        if re.search(r"[a-zɑ-ʒ]", t) and len(t) < 60:
            out.append(t)
    return out


def _section(page_html, lang):
    m = re.search(r'<h2[^>]*id="' + lang + r'"', page_html)
    if not m:
        return ""
    nxt = re.search(r"<h2[^>]*id=", page_html[m.end():])
    return page_html[m.end(): m.end() + nxt.start()] if nxt else page_html[m.end():]


def wiktionary(word):
    url = "https://en.wiktionary.org/w/api.php?" + urllib.parse.urlencode(
        {"action": "parse", "page": word, "prop": "text", "format": "json", "redirects": 1})
    d = _get(url)
    page = d.get("parse", {}).get("text", {}).get("*", "")
    for lang in ("Swahili", "English"):
        spans = _ipa_spans(_section(page, lang))
        if spans:
            return spans[0], "Wiktionary (" + lang + ")", "https://en.wiktionary.org/wiki/" + urllib.parse.quote(word) + "#" + lang
    return None


def wikipedia(word):
    for title in (word, word + ", Kenya", word + " County", word + " Province"):
        url = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "parse", "page": title, "prop": "text", "section": 0, "format": "json", "redirects": 1})
        try:
            d = _get(url)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise
            continue
        except Exception:
            continue
        p = d.get("parse")
        if not p:
            continue
        spans = _ipa_spans(p.get("text", {}).get("*", ""))
        if spans:
            return spans[0], "Wikipedia", "https://en.wikipedia.org/wiki/" + urllib.parse.quote(p.get("title", title).replace(" ", "_"))
    return None


class Busy(Exception):
    """The site asked us to slow down: don't record a miss, try next time."""


def find(word):
    for fn in (wiktionary, wikipedia):
        try:
            r = fn(word)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise Busy() from e
            r = None
        except Exception:
            r = None
        if r:
            return r
    return None


def lookup_many(words, cache_path, budget=20.0):
    """{word: (ipa, source, url) or None} for each word, using and filling the cache."""
    try:
        cache = json.load(open(cache_path))
    except Exception:
        cache = {}
    now = time.time()
    out, todo = {}, []
    for w in words:
        c = cache.get(w.lower())
        if c and (c.get("ipa") or now - c.get("t", 0) < MISS_TTL):
            out[w] = (c["ipa"], c["source"], c["url"]) if c.get("ipa") else None
        else:
            todo.append(w)
    if todo and not os.environ.get("STORYMAPS_OFFLINE"):
        with ThreadPoolExecutor(max_workers=2) as ex:
            futs = {w: ex.submit(find, w) for w in todo[:25]}
            deadline = now + budget
            for w, f in futs.items():
                try:
                    r = f.result(timeout=max(0.1, deadline - time.time()))
                except Exception:
                    continue  # slow or offline: try again next time
                out[w] = r
                cache[w.lower()] = ({"ipa": r[0], "source": r[1], "url": r[2], "t": now} if r else {"ipa": None, "t": now})
        try:
            tmp = cache_path + ".tmp"
            json.dump(cache, open(tmp, "w"), ensure_ascii=False, indent=1)
            os.replace(tmp, cache_path)
        except Exception:
            pass
    return out
