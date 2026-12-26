"""The rules at the top of handlers/publications.py, and what is found at a link."""
import json
import re

import pytest

from handlers import publication_lookup
from handlers.common.models import NewPublication, Publication
from handlers.common.outside import Unreadable
from handlers.publication_list import KNOWN, LEAD
from handlers.publication_lookup import article_text, doi_in, look_up

ME, VAL = "u-admin", "u-viewer"
AT = "/admin/publications"
GOOD = {"title": " A  new paper ", "authors": ["Ann  Author"], "year": 2026, "kind": "article", "url": "https://journal.example/1"}


def wall(call):
    return {item["title"]: item for item in call(ME, "GET", AT)[1]["publications"]}


@pytest.fixture
def web(monkeypatch):
    """web({address: page}): every other address does not answer."""
    def _web(pages):
        def read(url):
            if url not in pages:
                raise Unreadable("The website did not answer.")
            page = pages[url]
            return url, "text/html", page if isinstance(page, str) else json.dumps(page)
        monkeypatch.setattr(publication_lookup, "read_page", read)
    return _web


def test_only_admins_see_or_change_it(call):
    assert call(VAL, "GET", AT)[0] == call(VAL, "POST", AT, GOOD)[0] == call(VAL, "POST", f"{AT}/lookup", {"link": "10.1234/x"})[0] == 403
    assert call(VAL, "PATCH", f"{AT}/{KNOWN[0]['publicationId']}", {"hidden": True})[0] == 403


def test_everything_that_ships_is_complete_and_by_the_lead():
    for item in KNOWN:
        Publication.model_validate(item)
        NewPublication.model_validate({k: v for k, v in item.items() if k not in ("publicationId", "credit")})
        assert LEAD in item["authors"] and len(set(item["authors"])) == len(item["authors"])
        assert bool(item.get("picture")) == bool(item.get("credit"))  # a picture always says whose it is
    for field in ("publicationId", "title", "url"):
        assert len({item[field].lower() for item in KNOWN}) == len(KNOWN)


def test_an_added_one_goes_up_newest_first(call):
    status, body = call(ME, "POST", AT, GOOD)
    first = body["publications"][0]
    assert (status, first["title"], first["authors"], first["addedBy"]) == (200, "A new paper", ["Ann Author"], "Avery Admin")
    assert body["lead"] == LEAD and len(body["publications"]) == len(KNOWN) + 1


@pytest.mark.parametrize("change", [{"url": "javascript:alert(1)"}, {"url": "http://journal.example/1"}, {"picture": "data:image/png,x"},
                                    {"picture": "https://a.example/x\" onerror=\"y"}, {"title": " "}, {"authors": []}, {"authors": [" "]},
                                    {"year": 20260}, {"kind": "advert"}, {"hidden": False}])
def test_what_does_not_belong_on_a_tile_is_refused(call, change):
    assert call(ME, "POST", AT, {**GOOD, **change})[0] == 400


def test_nothing_goes_up_twice(call):
    call(ME, "POST", AT, GOOD)
    assert call(ME, "POST", AT, {**GOOD, "url": "https://www.journal.example/1/#top"})[0] == 409
    doi = next(item["doi"] for item in KNOWN if item.get("doi"))
    assert call(ME, "POST", AT, {**GOOD, "url": "https://other.example/", "doi": doi.upper()})[0] == 409


def test_a_tile_can_be_taken_down_and_put_back_also_one_that_ships(call):
    one = KNOWN[0]
    assert call(ME, "PATCH", f"{AT}/{one['publicationId']}", {"hidden": True})[0] == 200
    assert wall(call)[one["title"]]["hidden"] is True and len(wall(call)) == len(KNOWN)
    status, body = call(ME, "POST", AT, {**GOOD, "url": one["url"]})
    assert status == 409 and "put it back" in body["error"]
    call(ME, "PATCH", f"{AT}/{one['publicationId']}", {"hidden": False})
    assert wall(call)[one["title"]]["hidden"] is False
    assert call(ME, "PATCH", f"{AT}/none", {"hidden": True})[0] == 404


@pytest.mark.parametrize("text, doi", [
    ("https://doi.org/10.1029/2020JC016934", "10.1029/2020JC016934"), ("doi:10.3390/rs11070859.", "10.3390/rs11070859"),
    ("https://www.frontiersin.org/articles/10.3389/fmars.2021.737416/full", "10.3389/fmars.2021.737416"),
    ("https://x.example/doi/pdf/10.1002/2014JC010561?download=true", "10.1002/2014JC010561"),
    ("https://doi.org/10.1016%2Fj.coastaleng.2019.103593", "10.1016/j.coastaleng.2019.103593"), ("https://x.example/about", None)])
def test_a_doi_is_found_in_what_people_paste(text, doi):
    assert doi_in(text) == doi


WORK = {"title": ["Foam &amp; <i>waves</i>"], "author": [{"given": "Ann", "family": "Author"}, {"name": "The Team"}],
        "published": {"date-parts": [[2026, 3]]}, "container-title": ["Journal"], "type": "journal-article",
        "abstract": "<jats:title>Abstract</jats:title><jats:p>We looked.</jats:p>", "license": [{"URL": "https://creativecommons.org/licenses/by/4.0/"}]}
REGISTER = "https://api.crossref.org/works/10.1234%2Fabc"


def test_a_doi_gives_the_whole_tile_and_the_page_its_picture(web):
    web({REGISTER: {"message": WORK}, "https://doi.org/10.1234/abc": '<meta property="og:image" content="/cover.jpg">'})
    found = look_up("10.1234/abc")
    assert (found["title"], found["authors"], found["year"], found["venue"]) == ("Foam & waves", ["Ann Author"], 2026, "Journal")
    assert (found["summary"], found["picture"], found["note"]) == ("We looked.", "https://doi.org/cover.jpg", None)


def test_an_institution_is_an_author_only_when_nobody_else_is(web):
    web({REGISTER: {"message": {**WORK, "author": [{"name": "The Team"}]}}})
    assert look_up("10.1234/abc")["authors"] == ["The Team"]


def test_a_journals_logo_is_not_a_picture_of_the_article(web):
    web({REGISTER: {"message": WORK}, "https://doi.org/10.1234/abc": '<meta property="og:image" content="/img/journal-logo-social.png?1">'})
    assert look_up("10.1234/abc")["picture"] is None


def test_an_abstract_is_only_taken_when_its_licence_allows(web):
    web({REGISTER: {"message": {**WORK, "license": [{"URL": "http://onlinelibrary.wiley.com/termsAndConditions"}]}}})
    assert look_up("10.1234/abc")["summary"] == ""


def test_a_page_without_a_doi_speaks_for_itself(web):
    web({"https://news.example/a": """<title>Waves | News</title><meta name="citation_author" content="Author, Ann B.">
        <meta property="og:title" content="Waves"><meta property="article:published_time" content="2025-02-01T00:00Z">
        <meta property="og:image" content="javascript:alert(1)">"""})
    found = look_up("news.example/a")
    assert (found["title"], found["authors"], found["year"], found["picture"]) == ("Waves", ["Ann B. Author"], 2025, None)


def test_a_link_that_cannot_be_read_can_still_be_filled_in_by_hand(call, web):
    web({})
    status, found = call(ME, "POST", f"{AT}/lookup", {"link": "https://closed.example/a"})
    assert status == 200 and found["title"] == "" and found["url"] == "https://closed.example/a" and "by hand" in found["note"]


def test_looking_up_what_is_there_already_says_so(call, web):
    web({})
    assert call(ME, "POST", f"{AT}/lookup", {"link": KNOWN[0]["doi"]})[0] == 409


def test_the_words_of_an_article_come_without_its_menus_and_scripts(web):
    web({"https://a.example/": "<nav>Menu</nav><h1>Title</h1><script>bad()</script><p>First  words.</p><p>" + "More. " * 200 + "</p>",
         "https://b.example/": "<p>Redirecting</p>"})
    assert article_text("https://a.example/").startswith("Title\nFirst words.\nMore. More.")
    with pytest.raises(Unreadable, match="article itself"):
        article_text("https://b.example/")


def test_the_page_has_a_name_for_every_kind():
    page = (publication_lookup.__file__.rsplit("/handlers/", 1)[0] + "/admin-app/src/pages/fame/HallOfFame.tsx")
    kinds = set(re.findall(r"^  (\w+): \['", open(page, encoding="utf-8").read(), re.M))
    assert kinds == set(Publication.model_fields["kind"].annotation.__args__)
