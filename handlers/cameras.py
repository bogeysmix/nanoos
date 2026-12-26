"""The beach cameras shown on the site: NANOOS's cameras in the WebCOOS network, a fixed list on purpose.

We link to each camera's own page. WebCOOS asks for credit and says nothing about embedding, and its API needs a key.
"""

_PAGE = "https://webcoos.org/cameras/"

CAMERAS = [
    {"id": slug, "name": name, "state": state, "lat": lat, "lon": lon, "url": _PAGE + slug, "credit": "WebCOOS / NANOOS"}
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
