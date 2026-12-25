# Draft: What are over-under intervals?

Status: draft for review (`/surgeiq-evergreen-content --draft`). Not in the site yet.

## Brief

- **Target question:** What are over-under intervals, how hard should the overs and unders be, and why do cyclists do them?
- **Reader:** a self-coached rider or coach who already trains with power, knows their FTP and has done steady threshold or sweet spot intervals, and has seen "over-unders" in a plan.
- **Slug and path:** `over-under-intervals`, `/guides/over-under-intervals/`
- **Title (55 characters):** Over-Under Intervals: How Hard and Why Cyclists Do Them
- **Meta description (152 characters):** Over-unders alternate just below and just above FTP with no rest between. Targets for any FTP, why coaches use them, and how to build and progress them.
- **SurgeIQ link:** the free workout builder (`/tools/workout-builder/`) makes the session with one repeat block and downloads it as a FIT file. In SurgeIQ Lab accounts, ride review overlays the planned targets on the power trace for each interval; accounts aren't open publicly, so the page says "part of SurgeIQ Lab accounts; that page says what's available".
- **Links out to SurgeIQ:** FTP and power zones, FTP test, sweet spot, endurance/threshold/VO2max, normalized power, ERG vs slope mode, recovery in training plans, read a structured workout, power zone calculator, workout builder.
- **Links in (add on implement):** read a structured workout (#repeats, which already mentions over-unders), sweet spot (progression after sweet spot), endurance/threshold/VO2max (threshold section).
- **Sources:**
  - TrainerRoad, "Over-Under Intervals & Workouts" (the common 2 min 95% / 2 min 105% format and the lactate rationale coaches give; read to confirm).
  - Palmer et al. 1999, *J Appl Physiol* (doi 10.1152/jappl.1999.87.3.1186): at the same average power, variable-intensity riding raised blood lactate and changed muscle fuel use, while oxygen uptake, heart rate and RPE stayed similar.
  - Bossi et al. 2020, *IJSPP* (doi 10.1123/ijspp.2019-0260): varying power within VO2max work intervals gave more time above 90% VO2max, with no higher lactate or RPE.
  - Brooks 2018, *Cell Metabolism* (doi 10.1016/j.cmet.2018.03.008): lactate is made all the time and is used as a fuel, which is the idea behind the "clearance" rationale.
- **Visuals:** (1) workout profile of 3 × 12 min over-unders with the site's `WorkoutFigure`; (2) a target table for FTPs of 200, 240 and 280 W.

### Minto pyramid

```
Situation:    Training plans include over-unders, and riders know steady threshold intervals.
Complication: The overs and unders are only a few percent apart, so a wrong FTP or the wrong
              targets turns them into something else, and the reasons usually given for them
              sound more certain than the evidence is.
Question:     What are over-under intervals, how hard should they be, and why do them?
Answer:       An over-under alternates short blocks just below and just above FTP, typically
              2 minutes at 95% and 2 minutes at 105%, with no rest between, so the whole block
              averages about FTP. Coaches use them to practise holding threshold while the pace
              changes; the claim that they train lactate clearance is reasoning, not something a
              study has tested directly.
Key line (order: what it is → how hard → why → how to build and progress):
  1. An over-under alternates blocks just below and just above FTP without recovering between them.
     └ 3 × 12 min (2 min 95% / 2 min 105%) / 5 min; WorkoutFigure
  2. Set the unders at 90–95% and the overs at 105–110% FTP, from an FTP you trust.
     └ FTP 240 W → 228 / 252 W; table for 200/240/280; overstated FTP turns overs into VO2max work
  3. Coaches use them for changes of pace around threshold; the lactate explanation is plausible but untested.
     └ Palmer 1999, Bossi 2020, Brooks 2018; load and NP barely differ from a steady block (60.2 vs 60; NP +0.4%)
  4. Progress by making the blocks or the overs longer, not the overs harder.
     └ steps; workout builder; ride review check
```

Vertical test: each point answers "how?" or "why?" for the one above it. Horizontal test: the four points cover definition, targets, purpose and method, and none repeats another. Point 2 is about numbers and point 3 is about reasons.

## Page copy

# What are over-under intervals?

**Lede:** An over-under interval alternates short blocks just below and just above your FTP with no rest between them. The common version is 2 minutes at 95% of FTP, then 2 minutes at 105%, repeated for 8 to 12 minutes, so the whole block averages about FTP. Coaches use over-unders to practise holding threshold power while the pace keeps changing, as it does in a race.

## An over-under swaps between just below and just above FTP without a break {#what}

A classic session looks like this:

`3 × 12 min (3 × [2 min @ 95% FTP / 2 min @ 105% FTP]) / 5 min easy`

Each 12-minute block has three "unders" and three "overs" back to back. You recover only between the blocks. With a warmup and cooldown it takes about 76 minutes.

> **Visual 1 (WorkoutFigure):** 15 min warmup, then a repeat block ×3 of [95% 2 min, 105% 2 min, 95% 2 min, 105% 2 min, 95% 2 min, 105% 2 min, 50% 5 min], then 10 min cooldown. Caption: "3 × 12 min over-unders: six 2-minute steps alternating 95% and 105% of FTP, then 5 minutes easy. The block averages FTP but never sits there."

The difference from a steady threshold interval is the swing. A steady 12 minutes at FTP asks you to hold one number. An over-under asks you to go over, settle back without stopping, and go over again, while you are already near your limit.

## Set the unders at 90–95% and the overs at 105–110% of FTP {#targets}

Most plans use 95% and 105%. Some coaches widen the gap to about 90% and 110% to make each change bigger. Either way, the overs and unders average out near 100%, which keeps the block at threshold.

With an FTP of 240 W:

- Unders at 95%: 228 W. Overs at 105%: 252 W.
- Wider version: 216 W and 264 W.

| FTP | Under 90% | Under 95% | Over 105% | Over 110% |
|---|---|---|---|---|
| 200 W | 180 W | 190 W | 210 W | 220 W |
| 240 W | 216 W | 228 W | 252 W | 264 W |
| 280 W | 252 W | 266 W | 294 W | 308 W |

> **Visual 2:** the table above, with a note that the power zone calculator gives the same numbers for any FTP.

The targets are only 5 to 10% either side of FTP, so the session depends on your FTP being right. If it's set too high, the overs are really VO2max efforts and the unders are threshold work with no relief, and the third block usually falls apart. If it's set too low, the session turns into sweet spot with a few surges. A recent FTP test, or a result you have matched in steady threshold intervals, is the starting point.

## Coaches use them for changes of pace at threshold; the lactate explanation is less certain {#why}

The common explanation is that the overs make lactate faster than you can use it, and the unders, still hard, teach your body to clear it without resting. Lactate isn't a waste product: muscles and other tissues use it as fuel all the time (Brooks, 2018). So the idea is reasonable. No study has tested over-unders in this threshold format against steady intervals, though, so treat the clearance claim as coaching reasoning rather than a measured result.

What the research does show is that changing the power changes the ride, even when the average stays the same:

- **Same average power, different response.** In Palmer and colleagues' study, trained cyclists rode 140 minutes either steady or at varying power with the same average. Blood lactate was higher in the varied ride, and the muscles used their fuel differently, while oxygen uptake, heart rate and perceived effort were about the same.
- **Varying power inside hard intervals.** Bossi and colleagues had well-trained cyclists do VO2max intervals with the same average power, either steady or varied within each interval. The varied version kept them above 90% of VO2max for longer, without higher lactate or perceived effort.

Neither study used the 95/105 format, so neither shows that over-unders make you faster than steady threshold work. They do show that a ride with surges isn't the same as a steady ride at its average.

The summary numbers miss this. The estimated load for 3 × 12 minutes of 95/105 over-unders is about 60, the same as 3 × 12 minutes steady at FTP. Normalized power is only about 0.4% higher. What the swings add is practice: going over threshold and coming back without stopping, which is what attacks, short climbs and pulls in a group ask of you.

## Progress by making the blocks or the overs longer, not the overs harder {#progress}

Start where steady threshold intervals already feel controlled. If you can't yet hold 2 × 15 minutes at 95–100% of FTP, sweet spot work is the better step first.

1. Start short: 3 × 8 minutes (two rounds of 2 min under / 2 min over) with 5 minutes easy between.
2. Lengthen the blocks: Move to 3 × 12, then 2 × 16 or 3 × 16.
3. Give the overs a bigger share: Go from 2 min under / 2 min over to 1 min under / 2 min over. That raises the share of time above FTP from half to two-thirds without raising any target.
4. Then, if you need it, widen the gap to 90% and 110%.

Change one thing at a time, and stop the session if your power on the overs drops more than a few percent. A failed over-under is usually a sign that FTP is set too high, or that you're tired, not that you need to try harder. Over-unders are hard sessions: most plans use one a week at most and put easy days around them (see the recovery guide).

In the free workout builder, add one repeat block with six alternating work steps and a recovery step, and set it to 3. Enter your FTP to see the targets in watts, then download the FIT file for your bike computer. Indoors, ERG mode handles the 2-minute changes well; outdoors, choose a road where you can hold power without stopping.

**In SurgeIQ Lab.** Ride review overlays the planned targets on your power trace for each interval, so you can see whether the overs held or faded in the last block. That is part of SurgeIQ Lab accounts; that page says what's available.

**Health note.** Over-unders are near-maximal work. This is general training information, not a plan for you. If you have a heart condition, are returning from illness or injury, or get chest pain, dizziness or unusual breathlessness, stop and see a doctor before doing hard intervals.

## FAQ

**Are over-unders threshold or VO2max training?**
They are threshold work. At 95% and 105% of an accurate FTP, the whole block averages about FTP. The overs sit at the top edge of the threshold zone, where it meets VO2max, but each lasts only a couple of minutes. Longer or harder overs, or an FTP set too high, shift more of the session into VO2max work.

**What is the difference between over-unders and sweet spot intervals?**
Sweet spot intervals are steady efforts a little below FTP, usually around 88–94%. Over-unders sit at FTP and alternate above and below it. Many plans use sweet spot first and over-unders later, once steady threshold efforts feel controlled.

**How often should I do over-under intervals?**
Most plans use them at most once a week, as one of one or two hard sessions, with easy riding around them. They are tiring and need recovery like any threshold session.

## How this guide was written (methodology)

Built from the common coaching format (TrainerRoad's over-under article, read to confirm the 2 min 95% / 2 min 105% structure and the lactate rationale) and three studies checked on Europe PMC. Palmer et al. 1999 and Bossi et al. 2020 compared varied and steady power at the same average; neither used the threshold over-under format, and the guide says so. Brooks 2018 is a review of lactate as a fuel. No study directly compares over-unders with steady threshold intervals for long-term gains, so the guide promises no outcome. Worked numbers: targets are FTP × percentage, rounded to whole watts; estimated load uses the workout builder's formula (hours × intensity² × 100 per step): 60.2 for 3 × 12 min of 95/105 over-unders against 60.0 steady; normalized power ratio ((0.95⁴ + 1.05⁴) ÷ 2)^¼ ≈ 1.004. Nothing here is dated; recheck the TrainerRoad link if it moves.

## Sources

- TrainerRoad. Over-Under Intervals & Workouts: The Science Behind Them and Tips for Success. https://www.trainerroad.com/blog/over-under-intervals-the-science-behind-them-and-tips-for-success/ (common format and the rationale coaches give)
- Palmer GS, Borghouts LB, Noakes TD, Hawley JA. Metabolic and performance responses to constant-load vs. variable-intensity exercise in trained cyclists. J Appl Physiol. 1999;87(3):1186-1196. https://doi.org/10.1152/jappl.1999.87.3.1186
- Bossi AH, Mesquida C, Passfield L, Rønnestad BR, Hopker JG. Optimizing interval training through power-output variation within the work intervals. Int J Sports Physiol Perform. 2020;15(7):982-989. https://doi.org/10.1123/ijspp.2019-0260
- Brooks GA. The science and translation of lactate shuttle theory. Cell Metab. 2018;27(4):757-785. https://doi.org/10.1016/j.cmet.2018.03.008
