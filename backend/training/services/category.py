"""App-defined FTP-only comparison bands, not federation upgrade criteria.

Power profiling context: https://www.trainingpeaks.com/blog/power-profiling/
That source does not validate these rounded category cutoffs. They are a simple
product heuristic and must be presented as such, not as official race categories.
"""
import math

BANDS = {
    'man': [('Novice', 0), ('4', 3.0), ('3', 3.5), ('2', 4.0), ('1', 4.5)],
    'woman': [('Novice', 0), ('4', 2.5), ('3', 3.0), ('2', 3.5), ('1', 4.0)],
}


def estimate_category(athlete):
    result = {
        'category': None, 'watts_per_kg': None,
        'method': 'FTP-only app estimate; not an official race category.',
        'bands': [],
    }
    if athlete.gender not in BANDS:
        return {**result, 'reason': 'No gender is chosen, so there are no comparison bands to show.' if not athlete.gender
                else 'No comparison benchmark is available for your selected gender.'}
    bands = BANDS[athlete.gender]
    result['bands'] = [{'category': label, 'min_watts_per_kg': lower} for label, lower in bands]
    if not athlete.performance_data_confirmed:
        return {**result, 'reason': 'Confirm your current FTP and weight to see an estimate.'}
    if not all(math.isfinite(value) and value > 0 for value in (athlete.ftp, athlete.weight_kg)):
        return {**result, 'reason': 'Enter a valid FTP and weight.'}
    ratio = athlete.ftp / athlete.weight_kg
    category = next(label for label, lower in reversed(bands) if ratio >= lower)
    return {**result, 'category': category, 'watts_per_kg': round(ratio, 2), 'reason': ''}
