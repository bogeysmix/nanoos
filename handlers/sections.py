"""The parts of the dashboard, in the order the public site shows them.

These come from the draft scope document. A section is "live" once its first panel is on the
public site, and its summary says what is there and what is still to come.
"""
SECTIONS = [
    {"id": "ocean-heat", "title": "Ocean heat", "status": "live",
     "summary": "Maps of sea surface temperature compared with normal, every month since 1981, and water temperature from gliders, buoys and the Cha'Ba mooring."},
    {"id": "ecosystem-response", "title": "Ecosystem response", "status": "live",
     "summary": "How strongly deep, nutrient-rich water rises along the coast, plankton compared with normal every month since 2003, an experimental estimate of toxic algae off California, and what it means for marine life."},
    {"id": "water-levels-waves", "title": "Water levels and waves", "status": "live",
     "summary": "Water levels at tide gauges compared with predictions, maps of sea height compared with normal, waves at the buoys with a forecast, and the days high tides reached flood levels. Flooding by waves running up the beach is still to come."},
    {"id": "situational-awareness", "title": "Situational awareness", "status": "live",
     "summary": "Weather along the coast with the forecast and warnings, live video from beach cameras and hourly pictures from buoys at sea, next to what the nearest instruments read. Photos of the same month can be laid over each other."},
]
