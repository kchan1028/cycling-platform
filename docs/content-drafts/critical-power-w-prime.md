# Draft: Critical power and W′ (W prime)

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** What is W′ (W prime), and how does critical power explain why surges wear you down?
- **Reader:** a self-coached cyclist with a power meter who races or rides in groups, has seen "W′ balance" or "critical power" in an analysis app, and knows what FTP is.
- **Path:** `/guides/critical-power-w-prime/` (kind `article`, crumbs Guides › Critical power and W′)
- **Title (47):** What Is W′ (W Prime)? Critical Power in Cycling
- **Meta description (146):** Critical power is the most you can hold without draining a fixed reserve called W′. How surges spend W′, how it refills, and how to estimate both.
- **Tools to act on it:** workout builder (`/tools/workout-builder/`) to build surge sessions with %FTP targets; FTP test guide for the threshold number SurgeIQ Lab uses.
- **Product honesty:** SurgeIQ Lab does not calculate critical power, W′ or W′ balance. The page says so and points to what the product does (%FTP targets, workout builder).
- **Overlap check:** no page explains CP or W′. `road-race-vs-criterium` and `pacing-a-climb` talk about surging and riding above threshold without the model; `normalized-power` says NP "hides the shape of a ride", which W′ balance addresses. This guide fills that gap.
- **Worked-example rider:** CP 250 W, W′ 20 kJ, FTP 250 W. These sit close to the group averages in one study the Jones & Vanhatalo review cites (CP 250 ± 47 W, W′ 20.6 ± 7.4 kJ from constant-power trials), and treat CP as equal to FTP for simplicity, which the page flags.

### Minto pyramid

```
Situation:    Riders know FTP, and analysis apps show "critical power" and a W′ balance
              line that drops during hard efforts.
Complication: FTP says nothing about how long you can ride above it, or why ten short
              surges can leave you as empty as one long effort.
Question:     What is W′, and how does critical power explain why surges wear you down?
Answer:       Critical power (CP) is the highest power you can hold without steadily using
              up a fixed reserve. W′ is that reserve: a set amount of work, measured in
              kilojoules, that you can do above CP. Every second above CP spends W′; below
              CP it refills, slowly, and faster the easier you ride. When it is empty you
              have to drop to CP or below.
Key line (order: what CP is → spending W′ → refilling W′ → measuring both → limits):
  1. Critical power is a boundary: below it effort can settle, above it you are on a clock.
  2. W′ is a fixed amount of work above CP, so time to exhaustion = W′ ÷ (power − CP).
  3. W′ refills below CP, slowly, and the easier the recovery the faster it comes back.
  4. You estimate CP and W′ from several maximal efforts lasting about 2–15 minutes.
  5. The model is an estimate: it fits efforts of a few minutes best, and recovery varies
     a lot between riders.
```

Vertical check: each point answers "how?" or "why?" under the answer. Horizontal check: the five points cover definition, depletion, recovery, measurement, limits, with no overlap.

---

## Page copy

# What is W′ (W prime)? Critical power in cycling

**Lede:** Critical power (CP) is the highest power you can hold without steadily using up a limited reserve. W′ ("W prime") is that reserve: a fixed amount of work, measured in kilojoules, that you can do above critical power. Every second above CP spends W′ at the rate you exceed it, and when it runs out you have to slow to CP or below. Below CP, W′ refills, slowly. For a rider with a CP of 250 W and a W′ of 20 kJ, 300 W lasts about 6 min 40 s and 350 W about 3 min 20 s.

**Outline (aside):** What CP is · Spending W′ · Refilling W′ · Measuring · Limits · Questions

## Critical power is the line between efforts that settle and efforts on a clock {#cp}

Ride a little below critical power and your breathing, heart rate and oxygen use rise for a few minutes and then level off. It's hard, but your body reaches a steady state. Ride a little above it and they never settle: oxygen uptake keeps climbing until it reaches its maximum, and you reach your limit. Exercise physiologists call these the heavy and severe intensity domains, and critical power is the boundary between them (Jones & Vanhatalo, 2017; Poole et al., 2016).

CP sits close to FTP, and many riders treat them as the same number. They aren't quite. In one study of 17 trained cyclists and triathletes, CP averaged 256 W and FTP (95% of a 20-minute test) 249 W; for individual riders the gap ranged from about 19 W below to 33 W above (Karsten et al., 2021). This guide uses a rider whose CP and FTP are both 250 W to keep the numbers simple.

## W′ is a fixed amount of work above critical power, so the harder you go, the sooner it's gone {#spend}

W′ is measured in joules, like the energy in a battery. Riding at 300 W with a CP of 250 W spends it at 50 joules per second. Riding at 350 W spends it at 100 joules per second. So the time you can last above CP is:

**time to exhaustion = W′ ÷ (power − CP)**

For a rider with a CP of 250 W and a W′ of 20 kJ (20,000 J):

| Power | Above CP | W′ spent per second | Time until W′ is empty |
|---|---|---|---|
| 275 W | 25 W | 25 J | 13 min 20 s |
| 300 W | 50 W | 50 J | 6 min 40 s |
| 350 W | 100 W | 100 J | 3 min 20 s |
| 400 W | 150 W | 150 J | 2 min 13 s |

So every hard effort has a price. A 20-second jump to 350 W costs this rider 2 kJ, a tenth of W′. It also explains the shape of a power-duration curve: the power you can hold falls quickly over the first few minutes and then flattens toward CP.

## W′ refills below critical power, slowly, and faster the easier you ride {#refill}

Drop below CP and W′ starts coming back, but much more slowly than it went. Measured in the lab, about half of a spent W′ returns in roughly four to five minutes of easy riding (Ferguson et al., reported in Jones & Vanhatalo, 2017; Poole et al., 2016). Recovery is quicker the further below CP you ride.

The most widely used model of this, Skiba's W′ balance, sets the recovery time constant from how far below CP you are (Skiba et al., 2012). For the 250 W rider:

- Floating at 85% of FTP (about 213 W, 37 W below CP), 40 seconds wins back only about 6% of the W′ already spent.
- Spinning easily at about 47% of FTP (119 W), 3 minutes wins back about 32%.

[VISUAL 1: W′ balance through the Crit surges 2 × 10 workout]

Repeated surges show it most clearly. SurgeIQ Lab's Crit surges 2 × 10 workout has twenty 20-second jumps at 130–150% of FTP, each followed by 40 seconds at 80–90%. In the W′ balance model, the first set of ten takes this rider from 20 kJ down to about 7 kJ, because the 40-second floats are too close to CP to refill much. Eight easy minutes bring it back to about 15 kJ, and the second set ends at about 6 kJ. Across the session the rider does 40 kJ of work above CP, twice their W′, which is only possible because it keeps refilling.

In a race, the power you ride between surges decides how much W′ comes back before the next one. Sitting in, soft-pedalling through corners, and staying out of the wind all lower the power between efforts and let W′ come back sooner. The [road race vs criterium guide](/guides/road-race-vs-criterium/) covers how that shapes training for each.

**In SurgeIQ Lab:** the app doesn't calculate critical power, W′ or W′ balance. Workouts use %FTP targets, and the [workout builder](/tools/workout-builder/) lets you set the length and power of surges and of the recoveries between them, which is where the W′ cost of a session is decided.

## You estimate CP and W′ from several maximal efforts of about 2 to 15 minutes {#measure}

Critical power and W′ come from the relationship between how hard you can go and for how long. The standard lab method is three to five all-out efforts at different fixed powers, chosen so each lasts between about 2 and 15 minutes, done on separate days (Jones & Vanhatalo, 2017).

Plot the total work of each effort against its duration and the points fall on a straight line. The slope is CP; where the line meets zero time is W′. With two efforts, for example:

- 3 minutes at 361 W = 65 kJ of work
- 12 minutes at 278 W = 200 kJ of work

The slope is (200 − 65) kJ ÷ 540 s = 250 W, which is CP. W′ is 65 kJ − (250 W × 180 s) = 20 kJ. More efforts across the range give a more reliable line.

A single 3-minute all-out test is a shortcut used in research: power falls through the test and settles at about CP for the last 30 seconds, and the work done above that end power estimates W′ (Jones & Vanhatalo, 2017; Poole et al., 2016). It has to be truly all-out from the start, which is hard to do well outside a lab.

Analysis apps often estimate CP and W′ from your best efforts in recent rides instead. That only works if those rides include real maximal efforts of the right lengths. If they don't, the numbers will be off. Maximal efforts are very hard; check with a doctor first if you have any health concerns. The [FTP test guide](/guides/ftp-test/) covers testing your threshold safely.

## Critical power and W′ are estimates, best for efforts of a few minutes {#limits}

The model is useful, but it simplifies:

- **It fits efforts of roughly 2 to 15 minutes best.** That is the range used to measure it. For sprints of a few seconds or efforts approaching an hour, the simple formula predicts less well.
- **Small errors in CP move everything.** A CP estimate of 200 W could really be anywhere from about 190 to 210 W (Poole et al., 2016). Because the time formula divides by power minus CP, a few watts' error changes the predicted time a lot at powers just above CP, and can make a W′ balance line hit zero while you are still riding.
- **Recovery varies between riders.** The review that sets out the W′ balance model notes that how fast W′ comes back is "highly variable between individuals" (Jones & Vanhatalo, 2017). Treat a W′ balance line as an estimate, not a fuel gauge.
- **There's more than one version.** Skiba's group revised the W′ balance model in 2015, and apps use different versions and settings, so the same ride can show different W′ balance lines in different apps.

## Questions {#faq}

### Is critical power the same as FTP?
No, though they are close. Both mark roughly the highest power you can sustain for a long time. In one study of trained cyclists, critical power averaged 7 W higher than FTP, but for individual riders the difference ranged from about 19 W lower to 33 W higher. Use one or the other consistently rather than swapping between them.

### What happens when W′ runs out?
You can no longer hold any power above critical power. You can keep riding, but only at or below CP until some W′ has come back. In a race that is the moment you get dropped from a surge you would have followed earlier.

### Why do apps show different W′ balance numbers for the same ride?
Because they start from different estimates of critical power and W′, and use different versions of the W′ balance model. A few watts' difference in CP changes how fast W′ drains and refills. Compare rides within one app rather than between apps.

---

## Visual spec

**VISUAL 1: W′ balance through the Crit surges 2 × 10 workout**
- Purpose: show that surges drain W′ step by step and that short floats near CP barely refill it, while an easy recovery does.
- Data: the `critSurges` example from `training-data.ts`, ridden at target (range midpoints; cooldown at 60%), for a rider with CP 250 W and W′ 20 kJ. W′ balance per second from Skiba et al. (2012), time constant 546·e^(−0.01·DCP) + 316 s with DCP from the mean below-CP power, as in the original paper. Computed: τ ≈ 544 s; W′ lows 18.0 → 7.4 kJ through set 1; set 2 lows 13.4 → 5.7 kJ; total work above CP 40 kJ.
- Chart: SVG, two stacked panels sharing a time axis (0–53 min). Top: target power (#ffb84d) with a dashed CP line at 250 W. Bottom: W′ balance in kJ (#8ecbff), 0–20 kJ axis, direct labels at the end of each set ("7 kJ left", "6 kJ left"). No legend. Same chart conventions as `NormalizedPowerChart`.
- Caption: "Each 20-second surge spends about 2 kJ of this rider's 20 kJ W′. The 40-second floats refill little, so ten surges leave about 7 kJ. The orange line is target power; the blue line is W′ balance."
- Alt text: "W′ balance for a 53-minute crit surge session: it falls in steps from 20 kJ to about 7 kJ over the first ten surges, recovers to about 15 kJ during eight easy minutes, then falls to about 6 kJ in the second set."

The time-to-exhaustion table carries the depletion point; no second chart needed.

## SEO / AEO package

- **Answer passage (first 60 words):** the lede's first three sentences define CP and W′ and say what happens above and below CP.
- **H2s are claims:** CP as boundary; W′ fixed and spent faster at higher power; W′ refills slowly; estimated from 2–15 min efforts; estimates with limits.
- **Entities:** critical power (CP), W′ (W prime), W′ balance (W′bal), functional threshold power (FTP), Skiba model, heavy and severe intensity domains, power-duration curve, 3-minute all-out test.
- **FAQ (FAQPage JSON-LD):** the three questions above; each answer stands alone.
- **Links out:** `/guides/road-race-vs-criterium/`, `/guides/ftp-test/`, `/tools/workout-builder/`; NextSteps: normalized power guide, pacing a climb, workout builder.
- **Links in (add on implement):**
  - `road-race-vs-criterium`: where it discusses repeated surges, a sentence linking to this guide ("each surge spends part of a limited reserve above threshold").
  - `pacing-a-climb`: where it warns against going out too hard, link the idea that power above threshold drains a fixed reserve.
  - `normalized-power`: in the "hides the shape of a ride" limit, point to W′ balance as one way to see it.
  - Guides hub: training group, next to normalized power.

## Methodology (for the `methodology` prop)

The definitions of critical power and W′, the intensity domains, the 2–15 minute testing method and the 3-minute all-out test come from two peer-reviewed reviews (Jones & Vanhatalo, 2017; Poole et al., 2016). The comparison of CP and FTP is from Karsten et al. (2021). The W′ balance model and its recovery time constant are from Skiba et al. (2012), as reported in the Jones & Vanhatalo review. The worked rider (CP 250 W, W′ 20 kJ) is illustrative and sits near one study's group averages; the crit surges numbers apply the 2012 model to SurgeIQ Lab's own example workout ridden exactly at target. Recheck if the W′ balance model's standard form changes. This guide is general information, not individual training advice.

## Sources

1. Jones, A. M. & Vanhatalo, A. (2017). The 'Critical Power' Concept: Applications to Sports Performance with a Focus on Intermittent High-Intensity Exercise. *Sports Medicine* 47(Suppl 1), 65–78. https://doi.org/10.1007/s40279-017-0688-0 (full text: https://pmc.ncbi.nlm.nih.gov/articles/PMC5371646/)
2. Poole, D. C., Burnley, M., Vanhatalo, A., Rossiter, H. B. & Jones, A. M. (2016). Critical Power: An Important Fatigue Threshold in Exercise Physiology. *Medicine & Science in Sports & Exercise* 48(11), 2320–2334. https://doi.org/10.1249/MSS.0000000000000939
3. Skiba, P. F., Chidnok, W., Vanhatalo, A. & Jones, A. M. (2012). Modeling the expenditure and reconstitution of work capacity above critical power. *Medicine & Science in Sports & Exercise* 44(8), 1526–1532. https://pubmed.ncbi.nlm.nih.gov/22382171/
4. Karsten, B. et al. (2021). Relationship Between the Critical Power Test and a 20-min Functional Threshold Power Test in Cycling. *Frontiers in Physiology* 11, 613151. https://doi.org/10.3389/fphys.2020.613151

## Open questions

1. **Karsten co-authors:** only the first author is verified; fill in the full author list from the paper when implementing.
2. **Skiba numbers are second-hand:** the 2012 paper's full text wasn't read; the time-constant formula and its behaviour come from the Jones & Vanhatalo review, which reproduces it. Fine for a guide, but noted.
3. **Model choice for the chart:** the 2012 method uses one time constant from the session's mean below-CP power (τ ≈ 544 s here). Using the float's own power instead (τ ≈ 691 s) gives a lower second-set minimum (about 3 kJ rather than 6 kJ). The copy says "about 6 kJ" and flags that versions differ; implementing should pin the numbers in a test.
4. **Product follow-up (not for this page):** a CP/W′ estimate or W′ balance chart on imported Strava rides would be a real feature; the page states plainly that the app doesn't have one.
