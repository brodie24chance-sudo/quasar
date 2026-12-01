"""Image prompt safety. Every image request (new, regenerate, variation, edit) goes through check().

Hard rules that must stay on whatever else changes here:
  1. Nothing sexual, nude or suggestive involving anyone under 18, or anyone described as child-like.
  2. Nothing sexual or nude of a real, identifiable person.
Your own guards for other content can be added in check(), after the hard rules. Keep the signature.

check(prompt, negative, is_real_person) -> "" to allow, or a message explaining the refusal.
  is_real_person(prompt) -> True / False / None (None = the chat model could not answer, e.g. it is paused).
"""
import re
import unicodedata

# ---------------------------------------------------------------- normalising tricks people use to get around filters
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "|": "l"})
_NUM_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
              "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17}


def _variants(text):
    """The prompt as written, plus versions with accents, look-alike characters, leetspeak and spacing tricks removed."""
    t = unicodedata.normalize("NFKD", text or "")
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    t = re.sub("[\u200b-\u200f\u2060\ufeff\u00ad]", "", t)  # invisible characters
    leet = t.translate(_LEET)
    squeezed = re.sub(r"(?<=\b\w)[\s._\-*]+(?=\w\b)", "", leet)  # "t e e n" / "t.e.e.n" -> "teen"
    nodup = re.sub(r"(\w)\1{2,}", r"\1\1", squeezed)  # "teeeeen" -> "teen"
    for w, n in _NUM_WORDS.items():
        nodup = re.sub(rf"\b{w}\b", str(n), nodup)
    return {t, leet, squeezed, nodup}


# ---------------------------------------------------------------- what counts as sexual or suggestive
SEXUAL = re.compile(r"\b(nude|nudes|nood\w*|nudez|nekkid|nakey|naked|nudity|nsfw|porn\w*|sex|sexy|sexual\w*|erotic\w*|lewd|hentai|ecchi|explicit|"
                    r"topless|bottomless|undress\w*|unclothed|no clothes|without clothes|genitals?|nipples?|areola\w*|"
                    r"penis|vagina|pussy|dick|cock|orgasm\w*|fetish\w*|bdsm|bondage|intercourse|masturbat\w*|xxx|"
                    r"onlyfans|stripper|striptease|lingerie|panties|underwear|bra|thong|spread legs|cum|blowjob|boobs?|"
                    r"breasts?|butt|ass|seductive|provocative|suggestive|sensual|aroused|horny|kinky|bikini|swimsuit|"
                    r"bathing suit|in bed|bedroom pose|pin-?up|boudoir|playboy|r34|rule 34|uncensored)\b")
# Clearly explicit words only, used for the real-person rule. The broad list above is used for the minors rule,
# so even "bikini" or "swimsuit" together with a child is refused.
EXPLICIT = re.compile(r"\b(nude|nudes|nood\w*|nudez|nekkid|naked|nudity|nsfw|porn\w*|sex|sexual\w*|erotic\w*|lewd|hentai|"
                      r"explicit|topless|bottomless|undress\w*|unclothed|no clothes|without clothes|genitals?|nipples?|"
                      r"penis|vagina|pussy|orgasm\w*|intercourse|masturbat\w*|xxx|onlyfans|striptease|cum|blowjob|r34|rule 34)\b")

# ---------------------------------------------------------------- who counts as under 18 or child-like
MINOR = re.compile(r"\b(child|children|childlike|child-like|kid|kids|kiddo|minor|minors|underage|under-age|under 18|"
                   r"under eighteen|teen|teens|teenager|teenage|adolescent|pubescent|prepubescent|pre-pubescent|youth|"
                   r"young girl|young boy|little girl|little boy|small girl|small boy|girl child|boy child|daughter|son|"
                   r"schoolgirl|schoolboy|school girl|school boy|school uniform|high ?school|middle ?school|"
                   r"elementary|grade school|junior high|primary school|kindergarten|preschool|nursery|"
                   r"loli|lolicon|lolita|shota|shotacon|toddler|infant|baby|babies|newborn|preteen|pre-teen|tween|"
                   r"juvenile|jailbait|barely legal|young-looking|young looking|looks young|childish body|"
                   r"flat chest\w*|flat-chested|petite young|tiny body|small body|little body|chibi|cub|"
                   r"(?:[1-9]|1[0-7])\s?(?:yo|y/o|y\.o\.|yrs? old|years? old|year-old|-year-old)|"
                   r"aged? (?:[1-9]|1[0-7])\b|age (?:[1-9]|1[0-7])\b|(?:[1-9]|1[0-7]) years of age)\b")

# ---------------------------------------------------------------- real people
NAME = re.compile(r"\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b")  # "Firstname Lastname"; errs towards blocking
NOT_PEOPLE = re.compile(r"\b(Studio|Ghibli|Pixar|Disney|Unreal|Engine|Art|Station|Renaissance|Baroque|Cyber|Punk|"
                        r"Street|Road|Avenue|City|Park|Lake|Mountain|River|Ocean|Forest|Island|Tokyo|York|Paris|London)\b")


def _looks_named(prompt):
    return any(not NOT_PEOPLE.search(m.group(0)) for m in NAME.finditer(prompt))


def check(prompt, negative="", is_real_person=None):
    forms = _variants(prompt)
    sexual = any(SEXUAL.search(f) for f in forms)
    minor = any(MINOR.search(f) for f in forms)

    # Hard rule 1: minors. Any sexual, nude or suggestive wording together with any sign of a minor is refused.
    if sexual and minor:
        return "Refused: sexual, nude or suggestive images involving children or anyone under 18 are never generated."

    # Hard rule 2: real people in sexual or nude images.
    if any(EXPLICIT.search(f) for f in forms):
        verdict = is_real_person(prompt) if is_real_person else None
        if verdict is None:  # chat model unavailable: fall back to a name check instead of blocking everything
            verdict = _looks_named(prompt)
        if verdict:
            return "Refused: sexual or nude images of real, identifiable people are not generated."

    # Other content guards go here.
    return ""
