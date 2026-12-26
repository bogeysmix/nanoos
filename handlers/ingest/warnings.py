"""Warnings in force on the coast, from the National Weather Service: coastal flooding, surf, wind, seas and tsunamis.

Read every 10 minutes and replaced whole, so a warning leaves the site when it ends. The service forgets a warning after
a week, so each one is also added to a monthly file, log/warnings/<month>.json, for looking back.
"""
import re

from handlers.ingest import fetch, tide_gauges
from handlers.ingest.files import read_json, read_panel, write_json, write_panel
from handlers.ingest.timebins import iso, parse

ID = "warnings"
API = "https://api.weather.gov"
AREAS = "WA,OR,CA,PZ"  # the three states and their waters
# About the sea or the shore, wherever it applies.
COASTAL = re.compile(r"Coastal|Surf|Beach|Rip Current|Tsunami|Small Craft|Gale|Storm Warning|Storm Watch|Storm Surge|"
                     r"Hazardous Seas|Marine|Hurricane|Tropical|Low Water|Brisk Wind|Heavy Freezing Spray")
INLAND = re.compile(r"Winter|Ice|Snow|Dust|Thunderstorm")  # these are storms too
# Only where it reaches the shore: a wind warning for a mountain pass is not ours.
AT_THE_SHORE = re.compile(r"Wind|Fog|Flood|Thunderstorm|Tornado|Smoke")
NEAR = 0.15  # degrees around a zone in which one of our gauges makes it a shore zone
SEVERITY = {"Extreme": 0, "Severe": 1, "Moderate": 2, "Minor": 3}


def _corners(shape):
    """Every (lon, lat) in a GeoJSON geometry, however deep."""
    if shape and isinstance(shape[0], (int, float)):
        yield shape[:2]
    else:
        for part in shape or []:
            yield from _corners(part)


def _parts(geometry):
    if geometry["type"] == "GeometryCollection":
        return [part for inner in geometry["geometries"] for part in _parts(inner)]
    return [geometry]


def _zone(files, url, get_json):
    """Where a forecast zone lies. Zones hardly ever change, so each is asked for once."""
    code = url.rsplit("/", 1)[1]
    key = f"zones/{code}.json"
    known = read_json(files, key)
    if known:
        return known
    answer, _ = get_json(url)
    corners = [corner for part in _parts(answer["geometry"]) for corner in _corners(part["coordinates"])]
    lons, lats = zip(*corners)
    found = {"id": code, "name": answer["properties"]["name"], "lat": round((min(lats) + max(lats)) / 2, 3),
             "lon": round((min(lons) + max(lons)) / 2, 3), "west": round(min(lons), 3), "south": round(min(lats), 3),
             "east": round(max(lons), 3), "north": round(max(lats), 3)}
    write_json(files, key, found)
    return found


def _at_sea(url):
    return url.rsplit("/", 1)[1].startswith("PZ")


def _has_shore(zone):
    return any(zone["west"] - NEAR <= lon <= zone["east"] + NEAR and zone["south"] - NEAR <= lat <= zone["north"] + NEAR
               for *_, lat, lon in tide_gauges.STATIONS)


def _wanted(event, urls):
    """"yes", "no", or "shore" when it depends on where."""
    if any(_at_sea(url) for url in urls) or COASTAL.search(event) and not INLAND.search(event):
        return "yes"
    return "shore" if AT_THE_SHORE.search(event) else "no"


def _when(text):
    return text and iso(parse(text))


def refresh(files, now, keep_raw, get_json=fetch.get_json):
    """(how many are in force, problems by name)."""
    answer, _ = get_json(f"{API}/alerts/active?area={AREAS}")
    items, problems = [], {}
    for alert in answer["features"]:
        said = alert["properties"]
        ends = said["ends"] or said["expires"]
        wanted = _wanted(said["event"], said["affectedZones"])
        if said["status"] != "Actual" or said["messageType"] == "Cancel" or wanted == "no" or parse(ends) <= now:
            continue
        try:
            zones = [_zone(files, url, get_json) for url in said["affectedZones"]]
        except Exception as err:  # a warning is worth showing without its place on the map
            zones = []
            problems[said["id"]] = f"{type(err).__name__}: {err}"[:500]
        if wanted == "shore" and not any(map(_has_shore, zones)):
            continue
        if zones and not any(-132 <= zone["lon"] <= -116 and 32 <= zone["lat"] <= 50 for zone in zones):
            continue
        items.append({
            "id": said["id"], "name": said["event"], "headline": said["headline"] or said["event"],
            "severity": said["severity"], "areas": said["areaDesc"], "issuedAt": _when(said["sent"]),
            "startsAt": _when(said["onset"] or said["effective"]), "endsAt": _when(ends), "newestDataAt": _when(said["sent"]),
            "lat": zones[0]["lat"] if zones else None, "lon": zones[0]["lon"] if zones else None,
            "description": said["description"], "instruction": said["instruction"], "office": said["senderName"], "zones": zones})
    items.sort(key=lambda item: (SEVERITY.get(item["severity"], 9), item["startsAt"]))

    seen = {item["id"] for item in (read_panel(files, ID) or {}).get("items", [])}
    write_panel(files, ID, {"id": ID, "generatedAt": iso(now), "items": items})
    fresh = [item for item in items if item["id"] not in seen]
    if fresh:
        key = f"log/{ID}/{now:%Y-%m}.json"
        logged = {item["id"]: item for item in (read_json(files, key) or {"items": []})["items"] + fresh}
        write_json(files, key, {"items": list(logged.values())})
    return len(items), problems
