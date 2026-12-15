"""A race course from a GPX file: its elevation profile, and who may set it."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from unittest.mock import patch

from django.test import TestCase
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart

from training.models import Athlete, CoachAthlete, Event, RaceCourse
from training.services.race_course import CourseError, course_profile, read_gpx

# About 1.11 km due north per 0.01° of latitude.
GPX = b'''<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
 <trk><name>Hill race</name><trkseg>
  <trkpt lat="45.00" lon="7.00"><ele>100</ele></trkpt>
  <trkpt lat="45.01" lon="7.00"><ele>150</ele></trkpt>
  <trkpt lat="45.02" lon="7.00"><ele>120</ele></trkpt>
 </trkseg></trk>
</gpx>'''


def multipart(data, name='course.gpx'):
    return {'data': encode_multipart(BOUNDARY, {'file': SimpleUploadedFile(name, data)}),
            'content_type': MULTIPART_CONTENT}


class CourseProfileTests(TestCase):
    def test_a_track_becomes_a_profile_every_50_m(self):
        name, points = read_gpx(GPX)
        self.assertEqual((name, len(points)), ('Hill race', 3))
        self.assertEqual({point[3] for point in points}, {0})
        course = course_profile(points)
        self.assertAlmostEqual(course['distance_m'], 2224, delta=5)
        profile = course['profile']
        self.assertEqual(profile[0][0], 0)
        self.assertEqual(profile[1][0] - profile[0][0], 50)
        self.assertEqual(profile[-1][0], course['distance_m'])
        self.assertGreater(course['climbing_m'], 30)   # smoothed, so a little under the raw 50 m
        self.assertLessEqual(course['climbing_m'], 50)

    def test_unusable_files_say_why(self):
        for data, message in (
                (b'<!DOCTYPE gpx [<!ENTITY x "y">]><gpx/>', 'document type'),
                (b'<notgpx/>', 'isn’t a GPX file'),
                (b'not xml', 'readable'),
                (GPX.replace(b'<ele>150</ele>', b''), 'elevation'),
                (b'<gpx xmlns="http://www.topografix.com/GPX/1/1"></gpx>', 'no track'),
                (b'<?xml version="1.0"?>' + b'<!-- ' + b'x' * 5000 + b' --><!DOCTYPE gpx><gpx/>', 'document type'),
                (GPX.replace(b'<ele>150</ele>', b'<ele>NaN</ele>'), 'elevation'),
        ):
            with self.subTest(message=message), self.assertRaisesMessage(CourseError, message):
                read_gpx(data)


class CourseSegmentTests(TestCase):
    def test_a_gap_between_segments_is_not_ridden_distance(self):
        split = GPX.replace(b'<trkpt lat="45.01" lon="7.00"><ele>150</ele></trkpt>',
                            b'<trkpt lat="45.01" lon="7.00"><ele>150</ele></trkpt></trkseg><trkseg>'
                            b'<trkpt lat="45.50" lon="7.00"><ele>150</ele></trkpt>')
        name, points = read_gpx(split)
        self.assertEqual([point[3] for point in points], [0, 0, 1, 1])
        # Ridden: 1.1 km in the first segment and 53 km in the second. Counting the 54 km jump
        # between them would make it about 109 km.
        course = course_profile(points)
        self.assertLess(course['distance_m'], 60_000)

    def test_a_height_jump_between_segments_is_not_a_climb(self):
        flat = (b'<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'
                b'<trkpt lat="45.00" lon="7.00"><ele>100</ele></trkpt><trkpt lat="45.01" lon="7.00"><ele>100</ele></trkpt>'
                b'</trkseg><trkseg>'
                b'<trkpt lat="45.01" lon="7.00"><ele>300</ele></trkpt><trkpt lat="45.02" lon="7.00"><ele>300</ele></trkpt>'
                b'</trkseg></trk></gpx>')
        course = course_profile(read_gpx(flat)[1])
        self.assertLess(course['climbing_m'], 1)

    def test_the_finish_never_shares_a_distance_with_the_last_sample(self):
        points = [(45.0, 7.0, 100.0, 0), (45.0 + 1000.02 / 111_195, 7.0, 110.0, 0)]
        distances = [at for at, _ in course_profile(points)['profile']]
        self.assertEqual(len(distances), len(set(distances)))

    def test_a_steady_climb_keeps_its_grade_to_the_finish(self):
        # 1,001 m at 10%: the last step must not become a steep ramp.
        points = [(45.0, 7.0, 0.0, 0), (45.0 + 1001 / 111_195, 7.0, 100.1, 0)]
        profile = course_profile(points)['profile']
        grades = [(b[1] - a[1]) / (b[0] - a[0]) for a, b in zip(profile, profile[1:])]
        self.assertLess(max(grades), 0.15)

    def test_millions_of_elements_are_refused_before_building_a_tree(self):
        from training.services import race_course
        with patch.object(race_course, 'MAX_ELEMENTS', 5), self.assertRaisesMessage(CourseError, 'too many points'):
            read_gpx(GPX)

    def test_an_unknown_encoding_is_an_unreadable_file(self):
        with self.assertRaisesMessage(CourseError, 'readable'):
            read_gpx(b'<?xml version="1.0" encoding="no-such-encoding"?><gpx/>')

    def test_bad_coordinates_are_skipped(self):
        _, points = read_gpx(GPX.replace(b'lat="45.01"', b'lat="NaN"'))
        self.assertEqual(len(points), 2)


class RaceCourseApiTests(TestCase):
    def setUp(self):
        self.rider_user = get_user_model().objects.create_user('course-rider')
        self.rider = Athlete.objects.create(user=self.rider_user, name='Rider')
        self.race = Event.objects.create(created_by=self.rider, athlete=self.rider, event_type='race', priority='A',
                                         title='Hill race', event_date=date.today() + timedelta(days=30))
        self.url = f'/api/events/{self.race.pk}/course/'

    def put(self, data=GPX, name='course.gpx'):
        return self.client.generic('PUT', self.url, **multipart(data, name))

    def test_the_rider_uploads_reads_tunes_and_removes_a_course(self):
        self.client.force_login(self.rider_user)
        self.assertIsNone(self.client.get(self.url).json())
        response = self.put()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['name'], 'Hill race')
        self.assertTrue(response.json()['has_review_route'])
        self.assertNotIn('route', response.json())
        self.assertTrue(RaceCourse.objects.get().route)
        self.assertEqual(self.client.get(self.url).json()['cda'], 0.32)
        tuned = self.client.patch(self.url, {'cda': 0.25, 'bike_kg': 7.5}, content_type='application/json')
        self.assertEqual((tuned.json()['cda'], tuned.json()['bike_kg']), (0.25, 7.5))
        self.assertEqual(self.client.patch(self.url, {'cda': 2}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(self.url, {'speed': 40}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(self.url, '{"cda": "NaN"}', content_type='application/json').status_code, 400)
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertFalse(RaceCourse.objects.exists())

    def test_bad_files_are_refused_and_keep_the_saved_course(self):
        self.client.force_login(self.rider_user)
        self.put()
        for data, name in ((b'<notgpx/>', 'course.gpx'), (GPX, 'course.fit')):
            self.assertEqual(self.put(data, name).status_code, 400)
        self.assertEqual(RaceCourse.objects.get().name, 'Hill race')

    def test_an_active_coach_may_manage_it_and_nobody_else(self):
        coach_user = get_user_model().objects.create_user('course-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach_user)
        self.assertEqual(self.put().status_code, 200)
        stranger = get_user_model().objects.create_user('stranger')
        Athlete.objects.create(user=stranger, name='Stranger')
        self.client.force_login(stranger)
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_only_races_take_a_course(self):
        self.client.force_login(self.rider_user)
        Event.objects.filter(pk=self.race.pk).update(event_type='club')
        self.assertEqual(self.client.get(self.url).status_code, 404)
