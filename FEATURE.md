# SurgeIQ Lab feature inventory

SurgeIQ Lab has the core tools to generate a cycling week, import rides, send structured workouts, and publish plans to an athlete. The gaps below follow the [product requirements](PRODUCT.md#competitive-product-gaps). See the [roadmap](ROADMAP.md) for the proposed order.

| Area | Implemented on main | Proposed gap |
| --- | --- | --- |
| [Planning](PRODUCT.md#riders-can-reconcile-the-week-they-planned-with-the-week-they-rode) | This Week generates and edits sessions from ride history and shows workouts scheduled in Calendar alongside them; generation plans around those workouts. After a missed hard session or a ride that ran long, This Week suggests changes with a reason for each, applied only when the rider chooses. The A-race date in Profile places each week in a base, build, peak or taper block that sets the week's objective, volume and hard sessions. Calendar supports manual scheduling, searchable presets, and multi-week templates. Generated sessions can match completed rides. | None from the current requirement. |
| [Ride analysis and devices](PRODUCT.md#riders-can-see-how-they-executed-a-workout-and-where-it-was-sent) | Strava and summary-level FIT ride import, load and performance trends, manual ride matching, planned versus actual duration, and FIT and Strava interval comparison for timed workouts, FIT/ZWO/ERG workout export, and direct Garmin workout send with edit and removal handling. | Show provider send and retry status. Validate direct Wahoo workout sync and assess Garmin and Wahoo ride import. |
| [Coaching](PRODUCT.md#coaches-can-review-a-roster-and-reuse-plans-without-losing-athlete-edits) | Coaches can view athletes, reuse training templates, assign draft sessions, and publish them to an athlete’s calendar. A roster shows each active athlete's week (completed, missed, still planned, drafts) and flags coach sessions the athlete moved, shortened, renamed or edited after publishing. | Add feedback on rides, and bulk plan assignment and updates with a publish preview. |

The Wahoo workout-send adapter is on main. Provider access and end-to-end device delivery still need confirmation.
