"""How high the sun stands, to ask no camera for a photo of the night. The same sums as public-app/src/cameras/sun.ts."""
from math import asin, atan2, cos, degrees, radians, sin

LIGHT = -4  # degrees. A little before sunrise and after sunset there is still something to see


def sun_height(lat, lon, at):
    days = at.timestamp() / 86_400 - 10_957.5  # since noon on 1 January 2000, UTC
    anomaly = radians(357.529 + 0.98560028 * days)
    long = radians(280.459 + 0.98564736 * days + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly))
    tilt = radians(23.439)
    declination = asin(sin(tilt) * sin(long))
    ascension = atan2(cos(tilt) * sin(long), cos(long))
    turn = radians(280.46062 + 360.98564737 * days + lon) - ascension
    return degrees(asin(sin(radians(lat)) * sin(declination) + cos(radians(lat)) * cos(declination) * cos(turn)))


def is_light(camera, at):
    return sun_height(camera["lat"], camera["lon"], at) > LIGHT
