from django.test import SimpleTestCase

from training.services.suggested_intervals import suggest_intervals


def detect(*segments):
    watts = [power for duration, power in segments for _ in range(duration)]
    return [(item['start'], item['end'], item['kind'])
            for item in suggest_intervals(list(enumerate((power,) for power in [*watts, watts[-1]])), [])]


class SuggestedIntervalTests(SimpleTestCase):
    def test_brief_surges_do_not_become_intervals(self):
        self.assertEqual(detect((180, 150), (45, 290), (180, 150), (30, 240),
                                (120, 150), (25, 300), (240, 150)), [])

    def test_brief_coasting_does_not_split_a_sustained_effort(self):
        self.assertEqual(detect((120, 125), (140, 255), (10, 0), (140, 255),
                                (60, 125), (240, 250), (120, 125)),
                         [(120, 410, 'work'), (410, 470, 'recovery'), (470, 710, 'work')])

    def test_short_repeats_include_only_the_recovery_between_efforts(self):
        self.assertEqual(detect((100, 125), (30, 300), (30, 125), (30, 300),
                                (30, 125), (30, 300), (100, 125)),
                         [(100, 130, 'work'), (130, 160, 'recovery'), (160, 190, 'work'),
                          (190, 220, 'recovery'), (220, 250, 'work')])

    def test_repeats_can_have_zero_watt_recoveries(self):
        self.assertEqual(detect((30, 320), (30, 0), (30, 320), (30, 0), (30, 320)),
                         [(0, 30, 'work'), (30, 60, 'recovery'), (60, 90, 'work'),
                          (90, 120, 'recovery'), (120, 150, 'work')])
