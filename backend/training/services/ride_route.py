"""Keep a bounded route preview while preserving gaps in the recording."""
from math import ceil, isfinite

SEMICIRCLE = 180 / (2 ** 31)
MAX_ROUTE_POINTS = 1200
MAX_POSITION_GAP_SECONDS = 60


def route_position(record, *, from_fit):
    if from_fit:
        lat = record.get('position_lat')
        lon = record.get('position_long')
        if not (_number(lat) and _number(lon)):
            return None
        lat, lon = lat * SEMICIRCLE, lon * SEMICIRCLE
    else:
        position = record.get('position')
        if not isinstance(position, (list, tuple)) or len(position) != 2:
            return None
        lat, lon = position
    if not (_number(lat) and _number(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    # Some providers use the origin as a placeholder for unavailable GPS.
    if lat == lon == 0:
        return None
    return [round(lat, 5), round(lon, 5)]


def _number(value):
    return type(value) in (float, int) and isfinite(value)


class RideRoute:
    def __init__(self):
        self.segments = []
        self.current = []
        self.last_second = None

    def add(self, second, point, *, split_on_missing):
        if point is None and not split_on_missing:
            return
        if point is None or self.last_second is not None and not 0 <= second - self.last_second <= MAX_POSITION_GAP_SECONDS:
            self._finish_segment()
        if point is not None:
            self.current.append(point)
            self.last_second = second

    def _finish_segment(self):
        if len(self.current) >= 2:
            self.segments.append(self.current)
        self.current = []
        self.last_second = None

    def result(self):
        self._finish_segment()
        # Reserve at most half of the budget for interior samples so ordinary
        # multi-segment routes keep the endpoints of each segment.
        step = max(1, ceil(sum(map(len, self.segments)) / (MAX_ROUTE_POINTS // 2)))
        remaining = MAX_ROUTE_POINTS
        output = []
        for segment in self.segments:
            if remaining < 2:
                break
            points = segment[:-1:step][:remaining - 1] + [segment[-1]]
            output.append(points)
            remaining -= len(points)
        return output
