"""The cameras shown on the site, a fixed list on purpose: NANOOS's beach cameras in the WebCOOS network, and the
cameras on NOAA's buoys from Washington to California.

The site plays the public HLS stream that each camera's own page plays, credits WebCOOS and links to that page.
WebCOOS's docs offer the streams to other websites (webcoos-docs.srv.axds.co/doc/providers.html). Its API, with the
archive of one-minute photos, needs a personal token (webcoos-docs.srv.axds.co/doc/access.html): handlers/photos/past.py.

A buoy has no video. It takes one picture an hour by daylight, six views side by side, all the way round. The list is of
the buoys that have had a camera; one that sends nothing is left out by the site.
"""

_PAGE = "https://webcoos.org/cameras/"
_STREAM = "https://stage-ams.srv.axds.co/stream/adaptive/nanoos/"

CAMERAS = [
    {"id": slug, "kind": "beach", "name": name, "state": state, "lat": lat, "lon": lon, "url": _PAGE + slug,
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

_STATION = "https://www.ndbc.noaa.gov/station_page.php?station="

BUOY_CAMERAS = [
    {"id": f"buoy-{station}", "kind": "buoy", "station": station, "name": name, "state": state, "lat": lat, "lon": lon,
     "url": _STATION + station, "stream": None, "credit": "NOAA National Data Buoy Center"}
    for station, name, state, lat, lon in [
        ("46087", "Neah Bay", "WA", 48.493, -124.727),
        ("46088", "New Dungeness", "WA", 48.332, -123.179),
        ("46041", "Cape Elizabeth", "WA", 47.351, -124.741),
        ("46029", "Columbia River Bar", "OR", 46.148, -124.508),
        ("46005", "West Washington", "WA", 46.147, -131.077),
        ("46089", "Tillamook", "OR", 45.928, -125.815),
        ("46050", "Stonewall Bank", "OR", 44.679, -124.535),
        ("46015", "Port Orford", "OR", 42.754, -124.839),
        ("46002", "West Oregon", "OR", 42.56, -130.523),
        ("46027", "St Georges", "CA", 41.84, -124.382),
        ("46022", "Eel River", "CA", 40.716, -124.54),
        ("46014", "Point Arena", "CA", 39.225, -123.98),
        ("46013", "Bodega Bay", "CA", 38.235, -123.317),
        ("46059", "West California", "CA", 38.067, -129.895),
        ("46026", "San Francisco", "CA", 37.75, -122.838),
        ("46042", "Monterey", "CA", 36.787, -122.408),
        ("46028", "Cape San Martin", "CA", 35.763, -121.9),
        ("46054", "West Santa Barbara", "CA", 34.274, -120.468),
        ("46053", "East Santa Barbara", "CA", 34.246, -119.842),
        ("46025", "Santa Monica Basin", "CA", 33.765, -119.077),
        ("46069", "South Santa Rosa", "CA", 33.657, -120.227),
        ("46086", "San Clemente Basin", "CA", 32.504, -118.029),
        ("46047", "Tanner Bank", "CA", 32.418, -119.535),
    ]
]
EVERY_CAMERA = {camera["id"]: camera for camera in (*CAMERAS, *BUOY_CAMERAS)}
