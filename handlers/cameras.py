"""The beach cameras shown on the site: NANOOS's cameras in the WebCOOS network, a fixed list on purpose.

The site plays the public HLS stream that each camera's own page plays, credits WebCOOS and links to that page.
WebCOOS's docs offer the streams to other websites (webcoos-docs.srv.axds.co/doc/providers.html). Its API, with the
archive of one-minute photos, needs a personal token (webcoos-docs.srv.axds.co/doc/access.html), so we don't use it.
"""

_PAGE = "https://webcoos.org/cameras/"
_STREAM = "https://stage-ams.srv.axds.co/stream/adaptive/nanoos/"

CAMERAS = [
    {"id": slug, "name": name, "state": state, "lat": lat, "lon": lon, "url": _PAGE + slug,
     "stream": f"{_STREAM}{slug}/hls.m3u8", "credit": "WebCOOS / NANOOS"}
    for slug, name, state, lat, lon in [
        ("oceanshores_west", "Ocean Shores, west view", "WA", 46.947, -124.141),
        ("oceanshores_east", "Ocean Shores, east view", "WA", 46.947, -124.141),
        ("westport_north", "Westport, north view", "WA", 46.886, -124.126),
        ("westport_south", "Westport, south view", "WA", 46.886, -124.126),
        ("newport_shilo", "Newport", "OR", 44.632, -124.064),
        ("siuslaw", "Siuslaw River mouth", "OR", 44.018, -124.137),
        ("bastendorff", "Bastendorff Beach", "OR", 43.345, -124.349),
    ]
]
