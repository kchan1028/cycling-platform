def unique_activity_loads(rows):
    """Keep the row with the highest load for each activity start time.

    Each row starts with (started_at, load) and may carry extra fields.
    """
    by_start = {}
    for row in rows:
        started, load = row[:2]
        previous = by_start.get(started)
        if previous is None or (load or 0.0) > (previous[1] or 0.0):
            by_start[started] = row
    return by_start.values()
