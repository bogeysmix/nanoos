"""Times and averages shared by the sources. Every time is UTC."""
import math
from datetime import datetime, timedelta, timezone


def parse(text):
    """'2026-12-25T21:40:19Z' or NOAA's '2026-12-25 21:40'."""
    moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def iso(moment):
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def hour_of(moment):
    return moment.replace(minute=0, second=0, microsecond=0)


def mean(values, digits):
    return round(sum(values) / len(values), digits) if values else None


def bearing(degrees):
    """The mean of some directions, in whole degrees below 360: between 350 and 10 lies 0, not 180. None where they
    cancel out."""
    east, north = (sum(turn(math.radians(value)) for value in degrees) / len(degrees) for turn in (math.sin, math.cos))
    return None if math.hypot(east, north) < 0.05 else round(math.degrees(math.atan2(east, north))) % 360


def hourly(samples, start, hours, digits, at_least=1, how=None):
    """The mean of each clock hour from `start`, or what `how` makes of its values, such as `max`. None where there are
    fewer than `at_least` samples."""
    bins = [[] for _ in range(hours)]
    for moment, value in samples:
        index = (moment - start) // timedelta(hours=1)
        if value is not None and 0 <= index < hours:
            bins[index].append(value)
    def one(values):
        value = how(values) if how else sum(values) / len(values)
        return None if value is None else round(value, digits)

    return [one(values) if values and len(values) >= at_least else None for values in bins]
