"""What every collected dataset is, who provides it, and what to know before drawing a conclusion from it.

Read by /public/catalog and by the data chat. A new source needs an entry here: a test checks.
`kind` says how it is stored: a "panel" has a file per source and a year per item, a "map" has a file per day.
"""
from handlers.ingest import buoys, gliders, tide_gauges
from handlers.ingest.maps import LAYERS

_HOURLY = "Lists hold one mean per hour, or per UTC day where stepHours is 24, beginning at startAt (UTC); null is a gap."
_FIELD = {
    "date": "the day of the map, UTC",
    "values": "one list for the whole map, row by row from the north, each row west to east; null is land or no data. ",
    "west": "longitude of the centre of the first cell",
    "north": "latitude of the centre of the first cell",
    "step": "degrees between neighbouring cells",
    "width": "cells in a row",
    "height": "rows",
}


def _map(layer_id, measures, url, caveats, value):
    layer = next(layer for layer in LAYERS if layer.ID == layer_id)
    return {"id": layer.ID, "title": layer.title, "kind": "map", "measures": measures, "provider": layer.source,
            "url": url, "caveats": f"Normal is {layer.baseline}. {caveats}",
            "fields": {**_FIELD, "values": _FIELD["values"] + value}}


CATALOG = [
    {
        "id": "tide-gauges", "title": "Coastal water level", "kind": "panel",
        "measures": f"Observed water level, predicted tide and the difference between them at {len(tide_gauges.STATIONS)} "
                    "tide gauges from Washington to San Diego",
        "provider": "NOAA CO-OPS", "url": "https://tidesandcurrents.noaa.gov/",
        "caveats": "Preliminary readings, which NOAA may revise. Heights are above each station's mean sea level. The "
                   "difference is measured against the predicted tide, not against a seasonal or long-term average, so "
                   "it includes weather, season and sea level rise.",
        "fields": {"observed": f"water level, metres above mean sea level. {_HOURLY}",
                   "predicted": f"predicted tide, metres above mean sea level. {_HOURLY}",
                   "anomaly": f"observed minus predicted, metres. {_HOURLY}",
                   "anomalyMax": "only where stepHours is 24: the highest hourly anomaly of each day, metres"},
    },
    {
        "id": "buoys", "title": "Offshore buoys", "kind": "panel",
        "measures": f"Water temperature and significant wave height at {len(buoys.STATIONS)} buoys off Washington, Oregon "
                    "and California",
        "provider": "NOAA National Data Buoy Center and CDIP, through NOAA CoastWatch", "url": "https://www.ndbc.noaa.gov/",
        "caveats": "Actual readings, not differences from normal. Not every buoy reports both: a list that is all null "
                   "means that instrument sent nothing. Check newestDataAt, because buoys go silent for months.",
        "fields": {"temperature": f"water temperature near the surface, degrees C. {_HOURLY}",
                   "waveHeight": f"significant wave height (mean of the highest third of waves), metres. {_HOURLY}",
                   "waveHeightMax": "only where stepHours is 24: the highest hourly waveHeight of each day, metres"},
    },
    {
        "id": "chaba-surface-temperature", "title": "Cha'Ba mooring", "kind": "panel",
        "measures": "Water temperature near the surface at the Cha'Ba mooring off La Push, Washington",
        "provider": "University of Washington Applied Physics Laboratory and NANOOS", "url": "https://nwem.apl.uw.edu/erddap",
        "caveats": "Actual readings, not differences from normal. From the shallowest sensor with good data, within 2 "
                   "metres of the surface. The mooring can stop reporting for weeks: check newestDataAt. "
                   "Only some deployments had a sensor near the surface, so earlier years have readings for some summers only.",
        "fields": {"temperature": f"water temperature, degrees C. {_HOURLY}"},
    },
    {
        "id": "gliders", "title": "Underwater gliders", "kind": "panel",
        "measures": "Water temperature by depth along glider lines from Washington to southern California: "
                    + ", ".join(line[1] for line in gliders.LINES),
        "provider": "IOOS Glider Data Assembly Center (California lines by Scripps Institution of Oceanography)", "url": "https://gliders.ioos.us/",
        "caveats": "Actual readings, not differences from normal. Gliders are out of the water for weeks or months "
                   "between deployments, so time is counted back from each line's own newest data. The glider moves, so a "
                   "change between columns can be a change of place as well as time.",
        "fields": {"columns": "one entry per 12 hours of dives, oldest first: at (UTC, the middle of the 12 hours), lat "
                              "and lon (mean position), and temperature, a list in degrees C by depth",
                   "depthStep": "metres per entry of a column's temperature list, starting at the surface"},
    },
    _map("sst-anomaly", "How much warmer or cooler than normal the sea surface is",
         "https://coastwatch.pfeg.noaa.gov/erddap/griddap/jplMURSST41anom1day.html",
         "The normal is 12 recent years, not a 30-year climate normal. Blended from satellites and gauges, so cloudy days "
         "are filled in. Thinned from a 0.01 to a 0.05 degree grid. The newest map is a few days old, and recent days are revised.",
         "Degrees C above normal"),
    _map("ssh-anomaly", "How much higher or lower than normal the sea surface stands",
         "https://coastwatch.noaa.gov/erddap/griddap/noaacwBLENDEDsshDaily.html",
         "The normal is one long-term mean, so the ordinary seasonal rise and fall is included. Satellite passes are days "
         "apart, and readings close to shore are the least certain. Some days are missing. Recent days are revised.",
         "Metres above normal"),
]
