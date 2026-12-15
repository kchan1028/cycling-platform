# Draft: Normalized power and intensity factor

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** Why is my normalized power higher than my average power, and what does intensity factor mean?
- **Reader:** a self-coached cyclist with a power meter who sees average power, normalized power (NP) and intensity factor (IF) in ride summaries and isn't sure which to trust. Knows what FTP is.
- **Path:** `/guides/normalized-power/` (kind `article`, crumbs Guides › Normalized power)
- **Title (50):** Why Is Normalized Power Higher Than Average Power?
- **Meta description (150):** Normalized power counts hard efforts for more than easy riding, so it sits above average power on varied rides. Intensity factor is NP divided by FTP.
- **Tools to act on it:** workout builder (`/tools/workout-builder/`) for a planned session's intensity and load; training load planner (`/tools/training-load-planner/`).
- **Overlap check:** `TrainingLoad.tsx` defines load as hours × intensity² × 100 and mentions TSS, but never explains NP or where a ride's intensity comes from. No public page explains NP or IF. This guide fills that gap and links to the training-load guide for the next step.

### Minto pyramid

```
Situation:    Ride summaries show average power and a higher normalized power, plus an
              intensity factor.
Complication: Average power understates how hard a ride with surges was, but it isn't
              obvious what normalized power is, why it's higher, or when to trust it.
Question:     Why is normalized power higher than average power, and what does
              intensity factor mean?
Answer:       Normalized power estimates the steady power that would have been about as
              hard on your body as the ride you did. Hard efforts cost far more than easy
              riding, so NP counts them for more and sits above average power whenever
              power varies. Intensity factor is NP divided by FTP: how hard the ride was
              relative to your threshold.
Key line (structure: how NP works → what the gap tells you → what IF adds → its limits):
  1. Normalized power weights hard efforts more heavily than easy riding, because their
     physiological cost rises steeply with intensity.
  2. The gap between NP and average power shows how variable the ride was.
  3. Intensity factor divides NP by FTP, which puts any ride on one scale and feeds
     training load.
  4. NP is a model with limits: it depends on an accurate FTP, hides the shape of a ride,
     and differs slightly between apps.
```

---

## Page copy

# Why is normalized power higher than average power?

**Lede:** Normalized power estimates the steady power that would have been about as hard on your body as the ride you actually did. Hard efforts cost far more than easy riding, so normalized power counts them for more and sits above average power whenever your power goes up and down. Intensity factor is normalized power divided by FTP: it says how hard a ride was relative to your threshold. On a 55-minute VO2max session for a rider with a 250 W FTP, average power is 179 W, normalized power is 213 W, and intensity factor is 0.85.

**Outline (aside):** How NP works · The gap · Intensity factor · Limits · Questions

## Normalized power counts hard efforts for more than easy riding {#how}

Average power treats every second the same: a minute at 400 W and a minute coasting average out to 200 W. But your body doesn't experience it that way. The cost of riding (breathing, lactate, the fuel your muscles burn) rises much faster than power does, so the minute at 400 W is far harder than two minutes at 200 W. Researchers reviewing cycling training data concluded that, because power varies so much, average power is "incommensurate with the cyclist's physiological strain" (Jobson et al., 2009).

Normalized power, devised by Andrew Coggan, corrects for this in four steps (Allen, Coggan & McGregor, 2019):

1. Smooth the power data with a 30-second rolling average, roughly how long your body takes to respond to a change in effort.
2. Raise each smoothed value to the fourth power, which makes hard efforts count for much more than easy ones.
3. Average those values.
4. Take the fourth root, to get back to watts.

The result is one number in watts that you can compare with a steady ride. Most bike computers, ride apps and analysis sites calculate it for you; the steps are here to show what the number means.

## The gap between normalized and average power shows how variable the ride was {#gap}

On a steady ride, normalized and average power are almost the same. The more your power surges and drops, the further apart they get. Here are four of SurgeIQ Lab's example workouts, ridden exactly at target by a rider with a 250 W FTP:

| Workout | Length | Average power | Normalized power | NP ÷ average |
|---|---|---|---|---|
| Endurance 90 | 90 min | 157 W | 158 W | 1.01 |
| Threshold 3 × 10 | 70 min | 185 W | 204 W | 1.10 |
| Crit surges 2 × 10 | 53 min | 186 W | 214 W | 1.15 |
| VO2max 5 × 3 | 55 min | 179 W | 213 W | 1.19 |

[VISUAL 1: VO2max 5 × 3 power trace with average and NP lines]

The VO2max session has a lower average than the threshold session, yet a higher normalized power, because its short, hard intervals cost more than their share of the time suggests. Normalized power divided by average power is sometimes called the variability index. Real rides usually vary more than these idealised workouts, because coasting, traffic, climbs and group surges all widen the gap.

## Intensity factor puts every ride on one scale: normalized power divided by FTP {#if}

Intensity factor (IF) is normalized power divided by your FTP. For the VO2max session, 213 W ÷ 250 W = 0.85. An IF of 1.0 means the ride was, by this measure, as hard as riding at threshold for the whole time; an hour-long all-out time trial comes out close to that.

Because IF is relative to FTP, it lets you compare rides with each other and with other riders. Coggan's published guide gives rough ranges: below 0.75 for recovery rides, 0.75–0.85 for endurance-paced rides, 0.95–1.05 for threshold intervals (counting only the work) and shorter road races (TrainingPeaks, Coggan). Treat these as rough: a steady zone 2 ride ridden exactly at target, like the Endurance 90 example, comes out at 0.63, lower than that table suggests for an endurance ride.

IF is also what turns a ride into a training load. Load is hours × IF² × 100, so an hour at FTP scores 100, and the 55-minute VO2max session scores about 66. The [training load guide](/guides/training-load-fitness-fatigue/) explains how those daily scores add up to fitness and fatigue.

**In SurgeIQ Lab:** for rides imported from Strava, the normalized power shown is the weighted average power Strava calculates, which Strava describes as similar to normalized power, and training load is calculated from it and your FTP. The [workout builder](/tools/workout-builder/) estimates a planned session differently: its average intensity is the time-weighted average of the %FTP targets, and its load adds up hours × intensity² × 100 step by step. For steady sessions the two methods agree; for interval sessions the builder's estimate is lower (54 rather than 66 for the VO2max 5 × 3), because it doesn't apply the fourth-power weighting.

## Normalized power is a model, with limits worth knowing {#limits}

Normalized power is useful, but it's an estimate built on assumptions:

- **It depends on your FTP.** IF and training load are only as good as the FTP behind them. If your FTP is set too low, every ride looks harder than it was. The [FTP test guide](/guides/ftp-test/) covers getting a fair number.
- **It hides the shape of a ride.** One number can't tell you whether a session was three long intervals or thirty short sprints. A review of power-meter data in cycling found that simple summary numbers "cannot reflect a session's variable distribution of power output" (Passfield et al., 2017). Look at time in each [power zone](/tools/power-zones/) or at the power trace as well.
- **It's for looking back, not for pacing.** Pace intervals by their target power. Chasing a normalized power number during a ride tends to encourage surging, which raises NP without making the training any better.
- **Apps calculate it slightly differently.** Strava's weighted average power, and similar figures from other platforms, follow the same idea with their own details, so the same ride can show a few watts' difference between apps. Compare rides within one app.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **Is normalized power the same as Strava's weighted average power?** They're closely related. Strava's API documentation describes its weighted average power as similar to normalized power. The two follow the same idea of weighting hard efforts more, but each platform has its own calculation details, so the numbers can differ by a few watts for the same ride.
- **Can normalized power be lower than average power?** Almost never. On a perfectly steady ride the two are equal, and any variation pushes normalized power above average power. Small differences in how the first 30 seconds of a ride are handled can very occasionally put it a watt or so below.
- **Is a higher normalized power always better?** No. A higher normalized power means a harder ride relative to its length, not a better one. Easy rides are meant to have a low normalized power and intensity factor; what matters is whether each ride matched its purpose.

## How this guide was written {#method}

The normalized power method follows Allen, Coggan and McGregor's book; the intensity factor definition and ranges come from Coggan's TrainingPeaks article; the point that average power understates effort comes from a peer-reviewed review of cycling training data. The worked numbers apply the standard calculation (30-second rolling average, fourth power, average, fourth root) to SurgeIQ Lab's own example workouts at a 250 W FTP, ridden exactly at target, so real rides of the same workouts will vary more. Strava's description of weighted average power is from its API reference. Normalized Power, Intensity Factor and Training Stress Score are names TrainingPeaks marks as registered; this guide uses the plain terms. This guide is general information, not individual training advice.

**Sources**
- Allen, H., Coggan, A. R. & McGregor, S. (2019). *Training and Racing with a Power Meter* (3rd ed.). VeloPress.
- Coggan, A. R. Normalized Power, Intensity Factor and Training Stress Score. TrainingPeaks. https://www.trainingpeaks.com/learn/articles/normalized-power-intensity-factor-training-stress/
- Jobson, S. A., Passfield, L., Atkinson, G., Barton, G. & Scarf, P. (2009). The analysis and utilization of cycling training data. *Sports Medicine*, 39(10), 833–844. https://doi.org/10.2165/11317840-000000000-00000
- Passfield, L., Hopker, J. G., Jobson, S., Friel, D. & Zabala, M. (2017). Knowledge is power: Issues of measuring training and performance in cycling. *Journal of Sports Sciences*, 35(14), 1426–1434. https://doi.org/10.1080/02640414.2016.1215504
- Strava API reference, activity model, `weighted_average_watts`. https://developers.strava.com/docs/reference/

**Next steps (NextSteps component)**
- Training load, fitness and fatigue: how each ride's load adds up
- Workout builder: see a planned session's intensity and load
- How to test your FTP: the number IF depends on

---

## Visual specs (infographic-designer)

1. **Power trace with average and normalized power.**
   - *Primary message:* short hard intervals pull normalized power well above average power.
   - *Form:* computed at render time from `EXAMPLES.vo2` at a 250 W FTP: a step line of second-by-second target power (warm #ffb84d for work, muted for recovery), with the 30-second rolling average as a thin blue (#8ecbff) line. Two horizontal reference lines are labelled directly: "Average 179 W" (muted) and "Normalized 213 W" (green #9cff78). The x-axis is minutes and the y-axis is watts from zero. There's no legend; the lines are labelled directly.
   - *Caption and alt:* "In this 55-minute VO2max session, average power is 179 W but normalized power is 213 W, because the five hard intervals count for more than their share of the time."

## SEO / AEO / GEO package

- **H1:** Why is normalized power higher than average power? The lede answers it in its first two sentences, and the third defines IF.
- **Schema:** Article, BreadcrumbList and FAQPage from `seo.ts` via `PageMeta` and `faq`.
- **Entities:** normalized power (NP), average power, intensity factor (IF), FTP, variability index, training load / Training Stress Score, weighted average power (Strava), Andrew Coggan, 30-second rolling average.
- **Links out:** /guides/training-load-fitness-fatigue/, /tools/workout-builder/, /guides/ftp-test/, /tools/power-zones/.
- **Links in (add on implement):**
  - `TrainingLoad.tsx`, at "intensity is power as a fraction of FTP": link "normalized power" to this guide.
  - `WorkoutBuilder.tsx` explainer list ("Average intensity…"): a line linking here for how a ridden session's intensity is measured.
  - `IndoorVsOutdoorPower.tsx` or `FtpAndZones.tsx`: a NextSteps entry, whichever reads naturally.
  - The /guides/ hub, "Structured training" group, next to training load.
- **PageMeta:** `{path: '/guides/normalized-power/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Normalized power', '/guides/normalized-power/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- **Builder load vs NP-based load (product, not content).** The workout builder's load estimate for interval sessions is 15–20% below an NP-based one (VO2max 5 × 3: 54 vs 66; Threshold 3 × 10: 69 vs 78). The draft states this honestly. Should the builder switch to an NP-style estimate so planned and ridden loads match? That would be a separate code change, and it would also shift the training-load guide's worked numbers.
- **On implement:** compute the table and the visual from `EXAMPLES` with a small `normalizedPower()` helper, pin the numbers with a test, and check the title and description lengths in that test.
- **Book source:** the four-step method is cited to Allen, Coggan & McGregor (2019). The book is the standard reference but isn't online; TrainingPeaks' help-center page with the formula returned 403 to my fetch. The ranges and IF definition are verified against the TrainingPeaks article.
