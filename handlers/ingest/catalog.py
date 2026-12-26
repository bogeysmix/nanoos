"""What every collected dataset is, who provides it, and what to know before drawing a conclusion from it.

Read by /public/catalog and by the data chat. A new source needs an entry here: a test checks.
`kind` says how it is stored: a "panel" has a file per source and a year per item, a "map" has a file per day.
"""
from handlers.ingest import buoys, chlorophyll, flood_days, gliders, oisst, tide_gauges, waves, weather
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


def _map(layer_id, measures, url, caveats, value, **fields):
    layer = next(layer for layer in (*LAYERS, oisst.MAP, waves.MAP, chlorophyll.MAP) if layer.ID == layer_id)
    normal = f"Normal is {layer.baseline}. " if layer.baseline else ""
    return {"id": layer.ID, "title": layer.title, "kind": "map", "measures": measures, "provider": layer.source,
            "url": url, "caveats": normal + caveats,
            "fields": {**_FIELD, "values": _FIELD["values"] + value, **fields}}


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
    {
        "id": "flood-days", "title": "Coastal flood days", "kind": "panel",
        "measures": f"Days on which the water passed NOAA's flood levels at {len(flood_days.STATIONS)} tide gauges, back "
                    "to 1920 at the oldest",
        "provider": "NOAA CO-OPS", "url": "https://tidesandcurrents.noaa.gov/high-tide-flooding/",
        "caveats": "Counted at the gauge from the day's highest water. It does not include waves running up a beach, and "
                   "does not say that a street flooded. Sea level rise makes later years flood more easily. NOAA adds "
                   "a month once it is verified, so the newest weeks are missing. Compare daysMeasured before comparing "
                   "years. Five gauges have no flood levels and are left out.",
        "fields": {"levels": "height of the minor, moderate and major flood level, metres above mean sea level",
                   "years": "one entry per calendar year: days that reached the minor, moderate and major level (a "
                            "moderate day is also counted as minor), and daysMeasured",
                   "floods": "every flood day: date, the highest level reached, and height, the day's highest water in "
                             "metres above mean sea level",
                   "outlook": "NOAA's expected number of minor flood days, low to high, for the 12 months from May of "
                              "year to April of the next",
                   "firstDataAt": "the first measured day",
                   "daysThisYear": "minor flood days so far in the newest measured year"},
    },
    {
        "id": "weather", "title": "Weather now", "kind": "panel",
        "measures": f"Wind, air temperature, pressure and visibility at {len(weather.NDBC_STATIONS) + len(weather.AIRPORTS)} "
                    "stations: buoys, headlands, piers and coastal airports",
        "provider": "NOAA National Data Buoy Center, through NOAA CoastWatch, and the NWS Aviation Weather Center",
        "url": "https://www.ndbc.noaa.gov/",
        "caveats": "Refreshed every 20 minutes, but a reading can be an hour old: check newestDataAt. Few stations measure "
                   "everything, and only the airports report visibility. They stop counting at 16.1 km, so that value means "
                   "at least that far. An airport a few kilometres inland can be in sun while the beach is in fog. "
                   "Stations with letters K and three more are airports, whose history begins when we began collecting.",
        "fields": {"windSpeed": f"metres a second. {_HOURLY}", "windGust": f"the hour's strongest gust, metres a second. {_HOURLY}",
                   "windDirection": f"degrees clockwise from north the wind comes from, as a vector mean. {_HOURLY}",
                   "airTemperature": f"degrees C. {_HOURLY}", "pressure": f"hPa, at sea level. {_HOURLY}",
                   "visibility": f"kilometres, 16.1 at most. {_HOURLY}",
                   "windGustMax": "only where stepHours is 24: the strongest hourly gust of each day, metres a second"},
    },
    {
        "id": "weather-forecast", "title": "Weather forecast", "kind": "panel",
        "measures": "The National Weather Service's forecast for the week at each tide gauge, by half days",
        "provider": "National Weather Service", "url": "https://www.weather.gov/",
        "caveats": "A forecast for the land beside the gauge, not for the open sea. Only the newest is kept.",
        "fields": {"periods": "one entry per half day: name, startAt and endAt (UTC), temperature (degrees C, the high by day "
                              "and the low by night), windLow and windHigh (metres a second), windFrom (compass "
                              "letters), rainChance (percent), summary and detail",
                   "issuedAt": "when the forecast was last updated (UTC)"},
    },
    {
        "id": "warnings", "title": "Coastal warnings", "kind": "panel",
        "measures": "Warnings, watches and advisories in force on the coast and its waters: flooding, surf, wind, seas, tsunamis",
        "provider": "National Weather Service", "url": "https://www.weather.gov/alerts",
        "caveats": "Read every 10 minutes. Not a substitute for weather.gov or a marine radio. Wind and fog warnings are "
                   "included only where a zone reaches the shore. No rows means that none is in force.",
        "fields": {"name": "what kind of warning", "severity": "Extreme, Severe, Moderate, Minor or Unknown, as the service has it",
                   "startsAt": "when the hazard begins (UTC), which can be in the future", "endsAt": "when it ends (UTC)",
                   "areas": "the places it covers, in words", "zones": "the forecast zones it covers, with their edges",
                   "office": "which forecast office issued it", "headline": "one line", "description": "the whole text",
                   "instruction": "what the service tells people to do"},
    },
    {
        "id": "wave-forecast", "title": "Wave forecast", "kind": "panel",
        "measures": f"Forecast waves at {len(waves.STATIONS)} buoys, hour by hour for 16 days",
        "provider": "NOAA GFS-Wave", "url": "https://polar.ncep.noaa.gov/waves/",
        "caveats": "A forecast, not a measurement, and much less certain after about a week. newestDataAt is when the "
                   "forecast was issued. Only the newest forecast is kept. The model is coarse near the shore and "
                   "among islands.",
        "fields": {"waveHeight": "significant wave height, metres, one per hour from startAt (UTC)",
                   "wavePeriod": "peak period of the largest wave system, seconds, one per hour",
                   "waveDirection": "where the largest wave system comes from, degrees clockwise from north, one per hour",
                   "issuedAt": "when the forecast begins (UTC)"},
    },
    _map(waves.MAP.ID, "The highest waves forecast for each day, 16 days ahead", "https://polar.ncep.noaa.gov/waves/",
         "A forecast, not a measurement, and much less certain after about a week. Days are UTC. Its dates run into the "
         "future. A day in the past keeps the last forecast made for it.",
         "Metres: the highest of the day's three-hourly significant wave heights", issuedAt="when the forecast began (UTC)"),
    _map(oisst.MAP.ID, "How much warmer or cooler than normal the sea surface was, month by month since September 1981",
         "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.html",
         "Its date is the first of the month. The sea has warmed since the normal was measured, so recent years "
         "read warmer than in the daily maps, which use a later normal: do not mix the two. The newest month is the mean "
         "so far. From October 1992 to September 1997 the server has only about half of the days.",
         "Degrees C above normal"),
    {
        "id": oisst.PANEL, "title": "Sea surface temperature since 1981", "kind": "panel",
        "measures": "Monthly mean sea surface temperature near the shore, averaged along four stretches of coast",
        "provider": "NOAA OISST v2.1",
        "url": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.html",
        "caveats": f"Averages of the cells within about 120 km of the shore. Normal is {oisst.MAP.baseline}. The sea has "
                   "warmed since then. The newest month is the mean so far: see days. From October 1992 to September "
                   "1997 the server has only about half of the days.",
        "fields": {"months": "one entry per month: month (as 1997-12), temperature in degrees C, anomaly in degrees C "
                             "above normal, and days, how many daily maps went into it",
                   "south": "southern edge of the stretch, latitude", "north": "northern edge, latitude"},
    },
    {
        "id": "upwelling", "title": "Upwelling along the coast", "kind": "panel",
        "measures": "How strongly deep, cold, nutrient-rich water rises near the shore, by month and by season since 1988, "
                    "averaged along four stretches of coast",
        "provider": "NOAA Southwest Fisheries Science Center (CUTI, Jacox and others 2018)",
        "url": "https://upwell.pfeg.noaa.gov/erddap/griddap/erdCUTIdaily.html",
        "caveats": "An estimate from ocean models and winds, not a measurement. Normal is the 1991 to 2020 average. The index "
                   "stops at 47 N, so Washington rests on that one latitude, off Grays Harbor. NOAA adds to it every few "
                   "weeks or months: check newestDataAt. A strong season does not by itself mean more fish. Another NOAA "
                   "index, the daily files named erd_upwell_daily, had its latitudes in reverse in December 2026: do not use it.",
        "fields": {"months": "one entry per month: month (as 2026-07), upwelling in square metres a second (cubic metres a second for "
                             "each metre of coast; above zero water rises, below zero it is pushed down), normal for "
                             "that calendar month, and days, how many went into it",
                   "seasons": "one entry per year: mean upwelling from April 1 to the day in seasonTo, or to September 30",
                   "latest": "season and normalSeason, the newest season and its 1991 to 2020 mean, and against: stronger or weaker "
                             "when it is outside the middle third of those 30 years, else usual",
                   "latitudes": "the latitudes of the index that were averaged",
                   "south": "southern edge of the stretch, latitude", "north": "northern edge, latitude"},
    },
    _map(chlorophyll.MAP.ID, "How much more or less plankton than normal the surface water holds, month by month since 2003, "
                             "from its chlorophyll",
         "https://coastwatch.pfeg.noaa.gov/erddap/griddap/osu2ChlaAnom.html",
         "Its date is the first of the month. Its makers call it highly experimental and meant for marine scientists. "
         "Satellites cannot see through cloud, so winter months rest on few clear days. Some months do not exist. "
         "Chlorophyll says how much plant plankton there is, not which kind: a toxic bloom counts as more. "
         "Differences near the shore are many times larger than those at sea.",
         "Milligrams of chlorophyll per cubic metre above normal"),
    {
        "id": chlorophyll.PANEL, "title": "Plankton since 2003", "kind": "panel",
        "measures": "Monthly chlorophyll against normal near the shore, along four stretches of coast",
        "provider": chlorophyll.MAP.source, "url": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/osu2ChlaAnom.html",
        "caveats": f"The cells within about 40 km of the shore. Normal is {chlorophyll.MAP.baseline}, so it lies inside the "
                   "record. Highly experimental, and least certain from November to February, when it is cloudy. Some "
                   "months are missing.",
        "fields": {"months": "one entry per month: month (as 2026-07), anomaly, the median cell in milligrams of chlorophyll per cubic "
                             "metre above normal, and above, the share of cells above normal, 0 to 1",
                   "south": "southern edge of the stretch, latitude", "north": "northern edge, latitude"},
    },
    _map("toxic-algae", "How likely a model thinks it is that algae hold the toxin domoic acid, off California and southern Oregon",
         "https://coastwatch.pfeg.noaa.gov/erddap/griddap/wvcharmV4_0day.html",
         "An experimental model, not a measurement, and NEVER a sign that shellfish are safe to eat: only the state health "
         "departments say that. It covers 31.3 to 43 N, so not Washington or most of Oregon. Many days are missing. Since "
         "June 2024.",
         "Chance, 0 to 1, of more than 10 picograms of domoic acid in each cell of Pseudo-nitzschia"),
]
