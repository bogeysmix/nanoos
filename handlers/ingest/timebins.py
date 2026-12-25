"""Times and averages shared by the sources. Every time is UTC."""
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


def hourly(samples, start, hours, digits, at_least=1):
    """The mean of each clock hour from `start`, None where there are fewer than `at_least` samples."""
    bins = [[] for _ in range(hours)]
    for moment, value in samples:
        index = (moment - start) // timedelta(hours=1)
        if value is not None and 0 <= index < hours:
            bins[index].append(value)
    return [mean(values, digits) if len(values) >= at_least else None for values in bins]
