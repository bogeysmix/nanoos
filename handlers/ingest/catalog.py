"""What each data source is, in words. The files say what the numbers are; this says what they mean.

The data workspace (handlers/warehouse.py) reads every file by its shape, so a source works there as soon as it is
collected. Its entry here is what tells the AI and the console's Data page the units, and what to be careful about.

  kind     "panel": panels/<id>.json, and history/<id>/<item>.json if there is one.   "map": maps/<id>/<date>.json
  fields   field name in the file -> what it is, with its unit
"""
CATALOG = [
    {
        "id": "tide-gauges", "kind": "panel", "title": "Tide gauges",
        "measures": "Water level at 12 tide gauges in Oregon and Washington, hour by hour, against the predicted tide.",
        "provider": "NOAA CO-OPS", "url": "https://tidesandcurrents.noaa.gov",
        "caveats": "Heights are metres above mean sea level at each station. Hours are averaged from preliminary "
                   "6-minute readings, which NOAA may still revise. The predicted tide leaves out weather, so the "
                   "anomaly is mostly storm surge, plus the season and long-term sea level rise. It is not a "
                   "comparison with a normal year.",
        "fields": {"observed": "measured water level, m above mean sea level",
                   "predicted": "predicted tide, m above mean sea level",
                   "anomaly": "observed minus predicted, m",
                   "state": "OR or WA"},
    },
    {
        "id": "chaba-surface-temperature", "kind": "panel", "title": "Cha'Ba mooring",
        "measures": "Hourly water temperature near the surface at the Cha'Ba mooring off La Push, Washington.",
        "provider": "University of Washington Applied Physics Laboratory, through NANOOS", "url": "https://www.nanoos.org",
        "caveats": "From the shallowest sensor with good data, at 1.0 or 1.5 m. The mooring has long gaps when it is "
                   "out of the water or a sensor fails.",
        "fields": {"temperature": "water temperature, degrees C", "depth": "depth of the sensor, m"},
    },
    {
        "id": "gliders", "kind": "panel", "title": "Underwater gliders",
        "measures": "Temperature from the surface down along three glider lines: La Push, Washington Shelf and "
                    "Trinidad Head, averaged over 12 hours.",
        "provider": "IOOS Glider Data Assembly Center", "url": "https://gliders.ioos.us",
        "caveats": "Each line shows its own newest 90 days, which can end months ago when no glider is in the water. "
                   "A glider moves, so a change along time is also a change of place. Most of this data has not "
                   "been quality checked.",
        "fields": {"temperature": "water temperature, degrees C",
                   "depth": "top of the depth step, m below the surface",
                   "depthStep": "thickness of one depth step, m"},
    },
]


def about(source):
    """The entry for one source. One nobody has described yet still gets a title."""
    return next((entry for entry in CATALOG if entry["id"] == source), {
        "id": source, "kind": "panel", "title": source.replace("-", " ").capitalize(), "measures": "", "provider": "",
        "url": "", "caveats": "Nobody has described this source yet.", "fields": {}})
