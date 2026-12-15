import type {RacePacingReviewData} from '../api/rideAnalysis';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import {elapsedTime} from '../utils/rideFormat';

const STATUS_MESSAGE = {
 no_saved_plan: 'This workout has no saved race-day targets. For future races, save the pacing workout on your calendar before linking a recording.',
 no_course_route: 'The saved plan has no course coordinates. Re-upload the GPX and update the calendar workout for a future race.',
 no_gps: 'This recording has no GPS samples. Load the original recording with GPS to compare course sections.',
 no_match: 'No continuous part of the recording could be matched to the saved course. Check that the ride and workout are linked correctly.',
};

export default function RideRacePacingReview({review, onFocus}: {
 review: RacePacingReviewData;
 onFocus?: (start: number, duration: number) => void;
}) {
 const unit = useDistanceUnit();
 return <section className="ride-analysis-panel" aria-labelledby="ride-race-pacing">
  <h2 id="ride-race-pacing">Race pacing review</h2>
  {review.status === 'no_saved_plan' ? <p>{STATUS_MESSAGE.no_saved_plan}</p> : <>
   {review.status === 'matched'
    ? <p>Recorded time and power cover the parts of each section matched by GPS.</p>
    : <p>{STATUS_MESSAGE[review.status]}</p>}
   {review.off_course && <p className="ride-analysis-note">
    Some GPS points fell off the saved course. Those stretches were excluded from the comparison.
   </p>}
   <ol className="ride-recorded-list">
    {review.sections.map(section => {
     const start = section.timeline_start_s;
     const end = section.timeline_end_s;
     return <li key={section.start_m}>
      <div className="ride-recorded-header">
       <div>
        <h4>{formatDistance(section.start_m / 1000, unit, 2)}–{formatDistance(section.end_m / 1000, unit, 2)} · {section.grade_pct}% grade</h4>
        <p>{section.route_coverage_pct}% course coverage{section.power_recorded_s > 0
         ? ` · ${elapsedTime(section.power_recorded_s)} of measured power` : ' · No measured power'}</p>
       </div>
       {onFocus && start !== null && end !== null && end > start && <button type="button" className="outline"
        onClick={() => onFocus(start, end - start)}>Show on timeline</button>}
      </div>
      <dl className="ride-recorded-metrics ride-pacing-metrics">
       <div><dt>Planned time</dt><dd>{elapsedTime(section.time_s)}</dd></div>
       <div><dt>Recorded time</dt><dd>{section.time_recorded_s === null ? '—' : elapsedTime(section.time_recorded_s)}</dd></div>
       <div><dt>Target power</dt><dd>{section.target_w} W</dd></div>
       <div><dt>Recorded power</dt><dd>{section.power_recorded_w === null ? '—' : `${section.power_recorded_w} W`}</dd></div>
      </dl>
     </li>;
    })}
   </ol>
  </>}
 </section>;
}
