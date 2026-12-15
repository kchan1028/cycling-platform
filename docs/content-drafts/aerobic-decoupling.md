# Draft: What is aerobic decoupling?

Status: draft for review (`/surgeiq-evergreen-content --draft`). Not in the site yet.

## Brief

- **Target question:** What is aerobic decoupling in cycling, and what does heart rate drift tell me?
- **Reader:** a self-coached rider or coach who trains with power and heart rate, has seen "Pw:HR" or "decoupling" in an app, and wants to know what the number means and whether to act on it.
- **Slug and path:** `aerobic-decoupling`, `/guides/aerobic-decoupling/`
- **Title (55 characters):** What Is Aerobic Decoupling? Heart Rate Drift in Cycling
- **Meta description (152 characters):** Aerobic decoupling is how far your power per heartbeat falls from the first half of a steady ride to the second. How to work it out and read the number.
- **SurgeIQ link:** the ride page in SurgeIQ Lab accounts shows aerobic decoupling on rides with at least an hour of steady riding after the first 10 minutes, with heart rate in each half and a button that shows the steady stretch on the timeline. Accounts aren't open publicly, so the page says "part of SurgeIQ Lab accounts; that page says what's available".
- **Links out to SurgeIQ:** durability (the power side of the same question), heart rate zones, endurance/threshold/VO2max, indoor vs outdoor power, training load and fatigue, workout builder.
- **Links in (add on implement):** durability guide (#limits or #yours: "the heart rate side is aerobic decoupling"), heart rate zones guide, endurance/threshold/VO2max guide (Zone 2 section).
- **Sources:** Friel/TrainingPeaks (convention and bands), Coyle & González-Alonso 2001 (why heart rate drifts), Heaps, González-Alonso & Coyle 1994 (dehydration grades the drift, in cyclists), Smyth et al. 2022 (decoupling varies widely between people and tracks performance, in 82,303 marathon runners).
- **Visual:** one chart of a steady two-hour ride: flat power, heart rate creeping up, halves shaded, ratio for each half labelled.

### Minto pyramid

```
Situation:    Riders with a power meter and heart-rate strap see a "decoupling" or "Pw:HR" percentage after long rides.
Complication: Heart rate climbs during a steady ride even when power doesn't, and the number moves with heat,
              fatigue and pacing as well as fitness, so it's easy to over-read one value.
Question:     What is aerobic decoupling, and what does it tell me?
Answer:       Aerobic decoupling is how much your power per heartbeat falls from the first half of a long,
              steady ride to the second. Coaches read under about 5% as well-coupled endurance at that
              intensity; a larger number means the effort was too hard to hold aerobically, or heat,
              dehydration or fatigue pushed heart rate up. It's most useful as a trend on comparable rides.
Key line (order: what it is → why it happens → how to read it → what else moves it → how to measure it):
  1. Decoupling compares power per heartbeat in the two halves of a steady ride.
     └ formula, worked example 200 W at 130 then 137 bpm = 5.1%
  2. Heart rate drifts upward on a long ride even when power doesn't change.
     └ Coyle & González-Alonso 2001: stroke volume falls after 10-20 min, mainly because heart rate rises
  3. Under 5% is read as good aerobic endurance at that intensity; over 10% usually means the ride was too hard.
     └ Friel/TrainingPeaks bands; Smyth 2022 low-decoupling runners were faster, decoupled later
  4. Heat, dehydration and fatigue raise decoupling too, so compare like with like.
     └ Heaps 1994: +10 and +18 bpm at 0.9% and 2.8% body-weight fluid loss, cycling at 65% of VO2peak
  5. A clean number needs an hour or more of steady riding after the warm-up.
     └ steps; trainer vs road; what SurgeIQ Lab measures
```

Vertical test: each point answers "how?" or "why?" of the one above it. Horizontal test: read alone, the five points define the number, explain it, give the reading, give the caveats and give the method. Points 3 and 4 don't overlap: 3 is what the number says about fitness, 4 is what else changes it.

## Page copy

# What is aerobic decoupling?

**Lede:** Aerobic decoupling is how much your power per heartbeat falls from the first half of a long, steady ride to the second. Coaches usually read under 5% as good aerobic endurance at that intensity. A bigger number means the effort was too hard to hold aerobically, or heat, dehydration or fatigue pushed your heart rate up. One ride's number says little on its own; the same ride repeated over weeks says much more.

## Decoupling compares power per heartbeat in the two halves of a steady ride {#what}

Split a steady ride into two halves of equal time. For each half, divide average power by average heart rate. That ratio is sometimes written Pw:HR, and it's how many watts you get for each beat. Decoupling is how far the ratio falls from the first half to the second, as a percentage of the first:

`decoupling = (first-half ratio − second-half ratio) ÷ first-half ratio × 100`

A worked example: you ride two steady hours at 200 W. Your heart rate averages 130 bpm in the first hour and 137 bpm in the second.

- First half: 200 W ÷ 130 bpm = 1.54 W per beat
- Second half: 200 W ÷ 137 bpm = 1.46 W per beat
- Decoupling: (1.54 − 1.46) ÷ 1.54 = 5.1%

When power is the same in both halves, the calculation reduces to heart rate alone: 1 − 130 ÷ 137 = 5.1%. If your heart rate had only reached 134 bpm, decoupling would be 3.0%.

Power doesn't have to be identical in both halves, because the ratio accounts for it, but it does have to be steady. A ride with long climbs, hard group surges or many stops mixes efforts that heart rate can't follow, and the result measures the ride's pattern rather than your endurance.

## Heart rate drifts upward on a long ride even when power doesn't change {#why}

On a long ride at constant power, heart rate creeps up. Physiologists call this cardiovascular drift. Edward Coyle and José González-Alonso describe it as heart rate rising while stroke volume, the amount of blood the heart pumps with each beat, falls, starting 10 to 20 minutes into exercise. They argue the faster heart rate is itself the main reason each beat pumps less, since the heart has less time to fill. Rising body temperature and fluid loss add to the drift.

Decoupling is that drift seen from the rider's side. Your power meter says the work hasn't changed; your heart rate says it's costing more. The fitter you are aerobically at a given power, the less the cost rises over an hour or two.

## Under 5% is read as good aerobic endurance; over 10% usually means the ride was too hard {#read}

The thresholds most riders see come from coaching practice. Joe Friel popularised the measure, and TrainingPeaks reads it in three bands:

| Decoupling on a steady ride | Usual reading |
|---|---|
| Under 5% | Strong aerobic endurance at that intensity |
| 5 to 10% | Some endurance limit or fatigue |
| Over 10% | The effort was probably above aerobic threshold, or longer than the rider's endurance can support yet |

These bands are rules of thumb, not lab cut-offs. They apply to the intensity you rode: 3% at an easy Zone 2 power and 3% at a harder tempo power say different things. A good result means "you can hold this power for this long without much strain"; it doesn't mean you'd stay coupled at a higher power.

Research outside cycling points the same way. In a study of 82,303 marathon runners, the third with the least decoupling ran faster relative to their critical speed and began to decouple later in the race than those with the most. Decoupling also varied widely between individuals, which is one reason to compare your number with your own past rides rather than with someone else's.

## Heat, dehydration and fatigue raise decoupling too, so compare like with like {#conditions}

Fitness isn't the only thing that moves the number. In a cycling study by Christopher Heaps, José González-Alonso and Edward Coyle, riders at 65% of their peak oxygen uptake had heart rates 10 bpm higher when they had lost about 0.9% of body weight in fluid, and 18 bpm higher at about 2.8%, compared with riding fully hydrated. The drift grew with the fluid deficit.

So the same ride can show 3% on a cool morning and 8% on a hot afternoon with no change in fitness. Other things that raise it:

- Heat, including a warm room on an indoor trainer with no fan.
- Too little fluid, especially on rides longer than an hour.
- Fatigue from hard training in the days before.
- Heart rate monitor errors, such as a wrist sensor losing contact or a chest strap that reads erratically until it's wet.

When the number jumps, check these before deciding your endurance has changed.

## A clean measurement needs an hour or more of steady riding after the warm-up {#measure}

To get a number you can compare over weeks:

1. Ride at least an hour, plus a warm-up, at a steady endurance power you can hold without surges. Many riders use the top half of Zone 2 or a fixed wattage they repeat each time.
2. Leave the first 10 minutes out. Heart rate takes several minutes to settle after you start, so including the warm-up skews the first half and can push the number up or down.
3. Keep power steady: no hard climbs, sprints or long stops in the stretch you measure. An indoor trainer in ERG mode makes this easy, with a fan to keep heat drift out.
4. Drink as you normally would, and repeat the test in similar conditions: the same route or trainer setup, similar temperature, similar fatigue.
5. Compare the number with your earlier tests at the same power. A falling number at the same power, or the same number at a higher power, suggests your aerobic endurance is improving.

**In SurgeIQ Lab.** Decoupling on the ride page is part of SurgeIQ Lab accounts; that page says what's available. The calculation skips the first 10 minutes, then looks for at least an hour where power and heart rate were both recorded with no pauses or gaps. That stretch only counts if minute-by-minute power stayed steady and the two halves' average power were within 10% of each other. The page shows the percentage, your average heart rate in each half, and a button that highlights the stretch it measured on the ride timeline. Rides without a steady hour show no decoupling number rather than a misleading one.

Decoupling is the heart rate side of a question [durability](/guides/cycling-durability/) asks with power alone: how well do you hold up as a ride goes on? Durability looks at how much power you can still produce after hours of work; decoupling looks at what holding a steady power costs you as the hours pass.

*Health note:* this guide is general information, not a training plan or medical advice. Heart rate that rises unusually fast, or that comes with chest pain, dizziness or breathlessness out of proportion to the effort, is a reason to stop and see a doctor, not a training number.

## Questions {#faq}

### Can I measure aerobic decoupling on an indoor trainer?

Yes, and it's often the easiest place to do it, because ERG mode holds power steady for you. Indoors you don't get cooling airflow, so use a fan and keep the room temperature similar between tests. Otherwise heat drift will raise the number.

### What does a negative decoupling number mean?

Your power per heartbeat was higher in the second half than the first. It usually means the first half included an easy warm-up, where heart rate is high for the low power you're riding, or that conditions got cooler as the ride went on. It doesn't mean you got fitter during the ride. Start measuring after the warm-up and keep power steady in both halves.

### Is aerobic decoupling the same as durability?

They're related but measure different things. Durability is how much of your fresh power you can still produce after a lot of work, such as your best 20 minutes after 2,000 kJ. Aerobic decoupling is how much harder your heart works to hold the same steady power over an hour or two. A rider can do well on one and less well on the other, so they're worth tracking side by side.

## Visual spec

**Figure: "Same power, rising heart rate"**
- **Point it makes:** on a steady ride, power stays flat while heart rate climbs, so the watts you get per beat fall from the first half to the second.
- **Data:** the worked example. A 2-hour-10-minute ride: the first 10 minutes as a ramping warm-up (greyed, labelled "left out"), then 120 minutes at 200 W. Heart rate rises smoothly from about 127 to 140 bpm, averaging 130 bpm over the first 60 minutes after the warm-up and 137 bpm over the second 60.
- **Chart type:** a two-axis line chart. Power is a flat blue (#8ecbff) line, with heart rate as a warm orange (#ff9f5a) line drawn solid and dashed so it doesn't rely on colour alone. The two halves are shaded panels labelled "1.54 W per beat" and "1.46 W per beat", with the result "Decoupling 5.1%" between them.
- **Caption:** "At a steady 200 W, heart rate averaged 130 bpm in the first hour and 137 bpm in the second, so each beat bought 5.1% less power."
- **Alt text:** "Line chart of a two-hour ride at a steady 200 watts. Heart rate rises from about 127 to 140 beats per minute. Power per beat falls from 1.54 watts in the first hour to 1.46 in the second, a decoupling of 5.1 percent."
- **Reuse:** the site's existing chart styling for public guides (dark panel, palette above, a data table in a `details` block for screen readers, like the other public charts). The data is synthetic and labelled as an example.

## SEO / AEO package

- **Answer passage (first 60 words):** the lede.
- **H1:** What is aerobic decoupling?
- **Title:** What Is Aerobic Decoupling? Heart Rate Drift in Cycling (55)
- **Description:** Aerobic decoupling is how far your power per heartbeat falls from the first half of a steady ride to the second. How to work it out and read the number. (152)
- **Entities, named consistently:** aerobic decoupling, Pw:HR (power to heart rate), cardiovascular drift, stroke volume, Zone 2, ERG mode, durability, Joe Friel, TrainingPeaks.
- **FAQ (FAQPage markup):** the three questions above. Each answer stands alone in plain text.
- **Internal links out:** `/guides/cycling-durability/`, `/guides/heart-rate-zones/` (Zone 2), `/guides/erg-vs-slope-mode/` (ERG), `/guides/endurance-threshold-vo2/`, `/guides/training-load-fitness-fatigue/` (fatigue), `/tools/workout-builder/` (build a steady test ride).
- **Links in:** durability guide, heart rate zones guide, endurance/threshold/VO2max guide.
- **Hub:** add to the "Structured training" group on `/guides/`, after durability, and add "aerobic decoupling" to that group's intro.

## Methodology (for the `methodology` prop)

The definition and the reading bands come from coaching practice as Joe Friel and TrainingPeaks describe them. For the physiology we used Coyle and González-Alonso's review of cardiovascular drift, and for the effect of fluid loss a study of trained cyclists by Heaps, González-Alonso and Coyle. Evidence linking decoupling to performance comes from marathon runners, since no cycling study of that size was found. We checked the arithmetic in the worked example, which is illustrative. Treat the 5% and 10% bands as rules of thumb, not lab thresholds. How SurgeIQ Lab measures decoupling was checked against the app's own calculation. Training notes are general, not a plan for any one rider.

## Sources

1. Joe Friel, TrainingPeaks: Aerobic Endurance and Decoupling. https://www.trainingpeaks.com/coach-blog/aerobic-endurance-and-decoupling/ (Pw:HR first half vs second half; under 5%, 5–10%, over 10% bands; heat, dehydration and fatigue as causes)
2. Coyle EF, González-Alonso J. Cardiovascular drift during prolonged exercise: new perspectives. *Exercise and Sport Sciences Reviews* 2001;29(2):88–92. https://doi.org/10.1097/00003677-200104000-00009 (stroke volume falls after 10–20 min; drift mainly from rising heart rate)
3. Heaps CL, González-Alonso J, Coyle EF. Hypohydration causes cardiovascular drift without reducing blood volume. *International Journal of Sports Medicine* 1994. https://doi.org/10.1055/s-2007-1021023 (cycling at 65% VO2peak; heart rate +10 and +18 bpm at 0.9% and 2.8% hypohydration; drift graded with hypohydration)
4. Smyth B, Maunder E, Meyler S, Hunter B, Muniz-Pumares D. Decoupling of internal and external workload during a marathon: an analysis of durability in 82,303 recreational runners. *Sports Medicine* 2022. https://doi.org/10.1007/s40279-022-01680-5 (low-decoupling third faster relative to critical speed, decoupled later; wide individual variation)

## Open questions

- The bands come from coaching convention (Friel/TrainingPeaks), and I found no cycling study validating 5% and 10% as cut-offs. The page says so. Confirm you're happy citing a vendor blog for them.
- The performance evidence is from runners, not cyclists. The page says so. Swap it if a comparable cycling study turns up.
- The app's steadiness rules are described in plain words (steady minute-by-minute power, halves within 10%). If those rules change in `backend/training/services/aerobic_decoupling.py`, the "In SurgeIQ Lab" paragraph needs updating.
