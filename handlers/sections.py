"""The parts of the dashboard, in the order the public site shows them.

These come from the draft scope document. None is built yet, so every one is "planned". Change a
section's status to "live" in the same pull request that ships its first panel.
"""
SECTIONS = [
    {"id": "ocean-heat", "title": "Ocean heat", "status": "planned",
     "summary": "How warm the water is at the coast, offshore and below the surface, compared with a normal year."},
    {"id": "ecosystem-response", "title": "Ecosystem response", "status": "planned",
     "summary": "Upwelling along the coast, and what it means for marine life."},
    {"id": "water-levels-waves", "title": "Water levels and waves", "status": "planned",
     "summary": "Water levels at tide gauges compared with predictions, with waves and coastal flooding."},
    {"id": "situational-awareness", "title": "Situational awareness", "status": "planned",
     "summary": "Live views from coastal cameras, to see conditions for yourself."},
]
