"""The parts of the dashboard, in the order the public site shows them.

These come from the draft scope document. A section is "live" once its first panel is on the
public site, and its summary says what is there and what is still to come.
"""
SECTIONS = [
    {"id": "ocean-heat", "title": "Ocean heat", "status": "live",
     "summary": "Water temperature below the surface from gliders, and at the Cha'Ba mooring. Satellite maps and a comparison with a normal year are still to come."},
    {"id": "ecosystem-response", "title": "Ecosystem response", "status": "planned",
     "summary": "Upwelling along the coast, and what it means for marine life."},
    {"id": "water-levels-waves", "title": "Water levels and waves", "status": "live",
     "summary": "Water levels at tide gauges compared with predictions. Waves and coastal flooding are still to come."},
    {"id": "situational-awareness", "title": "Situational awareness", "status": "planned",
     "summary": "Live views from coastal cameras, to see conditions for yourself."},
]
