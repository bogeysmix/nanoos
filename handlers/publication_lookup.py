"""From a pasted link or DOI to a filled-in form for the hall of fame, and from an article's page to its words.

Two places are asked. Crossref (the register behind DOIs) knows the title, authors and year of nearly everything with a DOI. The
page itself may name a picture, and says the rest in its metadata when there is no DOI. Either can fail, and the person
then fills in what is missing. What comes back is only a suggestion: nothing is stored until they save it.

An abstract is suggested only when Crossref says that the work has a Creative Commons licence. Otherwise it belongs to
the publisher, and the person writes a sentence of their own.
"""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from html.parser import HTMLParser
from urllib.parse import quote, unquote, urljoin

from handlers.common.models import (AUTHOR_LETTERS, AUTHORS_AT_MOST, PUBLICATION_TITLE_LETTERS, SUMMARY_LETTERS, URL_LETTERS,
                                    VENUE_LETTERS, WEB_ADDRESS)
from handlers.common.outside import Unreadable, read_page

DOI = re.compile(r"10\.\d{4,9}/[^\s\"<>?#&]+")
AFTER_A_DOI = re.compile(r"(/(full|abstract|pdf|epdf|html|meta|summary|xml)|\.pdf|[.,;)\]]+)$", re.I)
KINDS = {"dissertation": "thesis", "dataset": "dataset", "proceedings-article": "conference", "posted-content": "article"}
ARTICLE_LETTERS = 400_000
ARTICLE_AT_LEAST = 800  # with fewer letters it is a "please wait", a sign-in or an empty shell, not the article


def doi_in(text):
    found = DOI.search(unquote(text))
    if not found:
        return None
    doi = found[0]
    while AFTER_A_DOI.search(doi):
        doi = AFTER_A_DOI.sub("", doi)
    return doi


def look_up(link):
    """What can be found out about a link: every field of the form, empty where nothing was found."""
    link = link.strip()
    doi = doi_in(link)
    if doi and not re.match(r"https?://", link, re.I):
        link = f"https://doi.org/{quote(doi, safe='/:;()')}"
    elif not re.match(r"\w+://", link):
        link = f"https://{link}"
    link = re.sub(r"^http://", "https://", link, flags=re.I)
    with ThreadPoolExecutor(2) as pool:
        register, page = pool.submit(_register, doi), pool.submit(_page, link)
        register, page = register.result(), page.result()
    if not register and page.get("doi"):
        register = _register(page["doi"])
    if not register and not page.get("title"):
        problem = page.get("problem") or "That page does not say what it is."
        return {**_blank(link), "doi": doi, "note": f"{problem} You can still add it: fill in the rest by hand."}
    merged = {name: register.get(name) or page.get(name) or empty for name, empty in _blank(link).items()}
    missing = [word for name, word in (("authors", "the authors"), ("year", "the year")) if not merged[name]]
    note = f"We could not find {' or '.join(missing)}. Please fill that in." if missing else None
    return {**merged, "doi": register.get("doi") or page.get("doi") or doi, "url": link, "note": note}


def _blank(link):
    return {"title": "", "authors": [], "year": None, "kind": "article", "venue": "", "url": link, "picture": None, "summary": ""}


def _words(value, most):
    return " ".join(unescape(unescape(re.sub(r"<[^>]+>", " ", value if isinstance(value, str) else ""))).split())[:most]


def _register(doi):
    """What Crossref says. Empty when it does not know the DOI, or does not answer."""
    if not doi:
        return {}
    try:
        _, _, text = read_page(f"https://api.crossref.org/works/{quote(doi, safe='')}")
        work = json.loads(text)["message"]
        names = [_words(f"{one.get('given', '')} {one.get('family') or one.get('name') or ''}", AUTHOR_LETTERS)
                 for one in _people(work.get("author") or [])]
        dated = next((work[part]["date-parts"][0][0] for part in ("published", "issued") if work.get(part)), None)
        free = any("creativecommons.org" in str(one.get("URL")) for one in work.get("license") or [])
        return {"title": _words(next(iter(work.get("title") or []), ""), PUBLICATION_TITLE_LETTERS),
                "authors": [name for name in names if name][:AUTHORS_AT_MOST], "year": dated if isinstance(dated, int) else None,
                "kind": KINDS.get(work.get("type"), "article"),
                "venue": _words(next(iter(work.get("container-title") or []), "") or work.get("publisher"), VENUE_LETTERS),
                "summary": re.sub(r"^Abstract[.:]?\s+", "", _words(work.get("abstract"), SUMMARY_LETTERS)) if free else "", "doi": doi}
    except (Unreadable, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return {}


def _people(authors):
    """The people. Some publishers also list where they work as an author, so a name without a family name counts only alone."""
    return [one for one in authors if one.get("family")] or authors


class _Head(HTMLParser):
    """The metadata of a page: every <meta>, and the <title>."""

    def __init__(self):
        super().__init__()
        self.meta, self.title, self._in_title = {}, "", False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self._in_title = tag == "title" and not self.title
        if tag == "meta" and attrs.get("content"):
            self.meta.setdefault((attrs.get("name") or attrs.get("property") or "").lower(), []).append(attrs["content"])

    def handle_endtag(self, tag):
        self._in_title = self._in_title and tag != "title"

    def handle_data(self, data):
        if self._in_title:
            self.title += data


def _page(link):
    try:
        at, _, text = read_page(link)
    except Unreadable as problem:
        return {"problem": str(problem)}
    head = _Head()
    head.feed(text)

    def first(*names):
        return next((value for name in names for value in head.meta.get(name, []) if value.strip()), "")

    authors = [_forwards(_words(name, AUTHOR_LETTERS)) for name in head.meta.get("citation_author") or head.meta.get("dc.creator") or []]
    year = re.search(r"\b(19|20)\d\d\b", first("citation_publication_date", "citation_date", "citation_online_date", "dc.date",
                                               "article:published_time"))
    picture = urljoin(at, first("og:image:secure_url", "og:image", "twitter:image").strip())
    if "logo" in picture.lower().rsplit("/", 1)[-1]:  # the journal's, on every article it has. A drawn cover says more.
        picture = at
    picture = re.sub(r"^http://", "https://", picture)
    return {"title": _words(first("citation_title", "dc.title", "og:title") or head.title, PUBLICATION_TITLE_LETTERS),
            "authors": [name for name in authors if name][:AUTHORS_AT_MOST], "year": int(year[0]) if year else None,
            "kind": "thesis" if first("citation_dissertation_institution") else "article",
            "venue": _words(first("citation_journal_title", "citation_conference_title", "citation_dissertation_institution",
                                  "og:site_name"), VENUE_LETTERS),
            "picture": picture if picture != at and len(picture) <= URL_LETTERS and re.match(WEB_ADDRESS, picture) else None,
            "doi": doi_in(first("citation_doi", "dc.identifier"))}


def _forwards(name):
    """"Carini, Roxanne J." as "Roxanne J. Carini"."""
    last, comma, rest = name.partition(", ")
    return f"{rest} {last}" if comma and "," not in rest else name


class _Words(HTMLParser):
    """The words of a page, without its menus, scripts and styles."""
    SKIP = {"script", "style", "noscript", "nav", "header", "footer", "form", "svg", "button", "select", "template"}
    BREAKS = {"p", "div", "li", "h1", "h2", "h3", "h4", "h5", "br", "tr", "section", "figcaption"}

    def __init__(self):
        super().__init__()
        self.said, self._skipping = [], 0

    def handle_starttag(self, tag, _attrs):
        self._skipping += tag in self.SKIP
        if tag in self.BREAKS:
            self.said.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self._skipping:
            self._skipping -= 1

    def handle_data(self, data):
        if not self._skipping:
            self.said.append(data)


def article_text(url):
    """The words on a publication's own page, for the analyst. They are read each time and never stored."""
    _, _, text = read_page(url)
    page = _Words()
    page.feed(text)
    lines = (" ".join(line.split()) for line in "".join(page.said).split("\n"))
    said = "\n".join(line for line in lines if line)[:ARTICLE_LETTERS]
    if len(said) < ARTICLE_AT_LEAST:
        raise Unreadable("The website did not show the article itself.")
    return said
