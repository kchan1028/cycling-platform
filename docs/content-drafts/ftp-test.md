# Draft: How to test your FTP

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** How do you test your FTP, and which test should you use?
- **Reader:** a self-coached cyclist with a power meter or smart trainer who trains (or wants to train) with %FTP targets. They know what FTP stands for. They may have seen "20-minute test" and "ramp test" mentioned without knowing how the two differ or why they give different numbers.
- **Path:** `/guides/ftp-test/` (kind `article`, crumbs Guides › FTP test)
- **Title (52):** How to Test Your FTP: 20-Minute, Ramp and 8-Minute
- **Meta description (150):** How the 20-minute, ramp and 8-minute FTP tests work, how each converts to FTP, how to prepare and pace one, and how often to retest your zones.
- **Tools to act on it:** workout builder (`/tools/workout-builder/`) to build the test as a FIT file; power zone calculator (`/tools/power-zones/`) to turn the result into zones.
- **Overlap check:** `FtpAndZones.tsx` has a three-bullet "Estimating FTP" section, and its ramp bullet says the conversion "varies by protocol". This guide covers the protocols, the evidence, preparation, pacing and retesting. `FtpAndZones` keeps its short summary and links here. `HeartRateZones.tsx` already covers the 30-minute LTHR test, so this guide only links to it.

### Minto pyramid

```
Situation:    Every %FTP workout and zone depends on one number, your FTP.
Complication: Nobody rides all-out for an hour to find it, and the shorter tests give
              different numbers for the same rider.
Question:     How do you test your FTP, and which test should you use?
Answer:       Ride one short maximal effort and scale it down: 95% of a 20-minute test,
              75% of your best minute in a ramp test, or 90% of an 8-minute test. Each
              gives an estimate within a few percent, so pick the one that suits you,
              run it the same way every time, and retest every 4–8 weeks.
Key line (the order you'd do it in, starting with what the number means):
  1. Every FTP test estimates an hour's power from a shorter effort, so the result
     is an estimate.
  2. The three common tests trade length against how much they rely on the
     conversion; pick one and stick with it.
  3. Test rested, fuelled and on the same setup, so the result reflects fitness
     rather than conditions.
  4. In the 20- and 8-minute tests, pacing decides the result: start slightly
     conservative and finish hard.
  5. Turn the result into zones straight away, and retest every 4–8 weeks or when
     workouts stop matching how they feel.
```

---

## Page copy

# How to test your FTP

**Lede:** To test your FTP, ride one short maximal effort and scale it down. Take 95% of your average power from a 20-minute test, 75% of your best one-minute power from a ramp test, or 90% of your power from an 8-minute test. All three are estimates that land within a few percent of each other for most riders. The test you pick matters less than running the same one, under the same conditions, every time.

**Outline (aside):** What a test measures · The three tests · Before you test · Pacing · After the test · Build the test · Questions

> **Health note:** FTP tests are maximal efforts. If you have a heart or other medical condition, are new to hard exercise, or are coming back from illness, check with a doctor before testing. Stop at once if you feel chest pain, dizziness or unusual breathlessness.

## Every FTP test estimates an hour's power from a shorter effort {#what}

Functional threshold power (FTP) is the highest power you can hold in a roughly steady state for about an hour. Riding all-out for 60 minutes would measure it directly, but few riders do. It's hard to pace, hard to fit into a training week, and takes days to recover from.

So field tests use a shorter maximal effort and multiply it by a factor below 1. You can hold more power for 20 minutes than for 60, so the 20-minute test takes 95%. A shorter effort draws more on anaerobic energy, so the factor drops: 90% for 8 minutes and 75% for the best minute of a ramp.

The 20-minute version has been studied most. In trained cyclists, 95% of 20-minute power comes out close to lab threshold markers on average:

- **Lactate threshold:** 20 cyclists, strongly correlated. FTP tracked the threshold well in trained riders but tended to underestimate it in recreational riders (Valenzuela et al., 2018).
- **Maximal lactate steady state:** 15 cyclists, with a typical error of about 5% for an individual rider (Borszcz et al., 2019).
- **Time to exhaustion:** 23 trained cyclists held their 20-minute FTP for about 51 minutes on average, but individual times varied widely, with a standard deviation of about 16 minutes (Borszcz et al., 2018).

Not every study is that positive. Inglis et al. (2020) found that 95% of 20-minute power differed from maximal lactate steady state and didn't track its changes after training. Read any FTP result as a working number that may be a few percent off for you.

## The three common tests trade length against how much they lean on the conversion {#tests}

All three protocols below give the same rider an FTP of 250 W in the worked examples. In practice, they often give the same rider slightly different numbers.

| | 20-minute test | Ramp test | 8-minute test |
|---|---|---|---|
| The effort | 20 min all-out, evenly paced | Target rises every minute until you can't hold it | 2 × 8 min all-out, 10 min easy between |
| FTP = | 95% of 20-min average | 75% of best 1-min power | 90% of the higher 8-min average |
| Worked example | 263 W → 250 W | 333 W → 250 W | 278 W and 271 W → 250 W |
| Hardest part | Pacing and staying focused | Only the last few minutes are hard | Two efforts, both paced |
| Best suited to | Riders who can pace a long effort; the most-studied option | Smart trainers in ERG mode; first-timers | Riders who struggle with 20 minutes |

[VISUAL 1: the three test profiles]

### 20-minute test

This is the protocol from Hunter Allen and Andrew Coggan's *Training and Racing with a Power Meter*:

1. Warm up for about 20 minutes, including a few short, fast efforts.
2. Ride 5 minutes all-out, then 10 minutes easy.
3. Ride 20 minutes as hard as you can sustain evenly.
4. Cool down.

The 5-minute effort uses up some of your short-term anaerobic capacity, so the 20 minutes that follow lean more on aerobic power. Skip it and the 20-minute number can come out higher than your sustainable power.

### Ramp test

After a short warmup, the target rises in one-minute steps until you can't hold it. TrainerRoad's protocol, for example, sets FTP at 75% of the best one-minute power. A ramp test needs no pacing, which makes it easy to repeat. But it ends after a few minutes near your maximum, so it depends more on short, high-end power than the longer tests do. Riders with a strong anaerobic kick tend to get a higher ramp FTP than their 20-minute result, and steady diesel types a lower one. Ramp and 20-minute results aren't interchangeable, so don't mix them in one trend.

### 8-minute test

Carmichael Training Systems (CTS) designed this one. After a warmup, ride two all-out 8-minute efforts with 10 minutes of easy riding between them. FTP is 90% of the higher of the two averages. The shorter efforts are easier to pace and less daunting, but the 90% factor has had less independent testing than the 20-minute test's 95%. Riders with high anaerobic capacity may get a slightly high result.

[VISUAL 2: tested power vs FTP]

## Test rested, fuelled and on the same setup {#prepare}

A test measures your fitness on that day, under those conditions. Keep the conditions the same and the changes in your number will mostly be changes in fitness.

- **Rested:** no hard training for a day or two before. Testing at the end of a recovery week works well.
- **Fuelled and hydrated:** eat as you would before a hard training session.
- **Same power meter, calibrated:** run a zero offset (calibration) before you start. Two power meters can read a few percent apart, so compare results from the same one.
- **Same place:** many riders hold less power indoors than outdoors, mainly because of heat and a fixed position. If you do your structured work indoors, test indoors with a fan. Outdoors, use a road or climb with no stops, junctions or descents.
- **Same protocol:** a 20-minute result and a ramp result for the same rider can differ by more than a real change in fitness.

## Pacing decides a 20- or 8-minute test {#pacing}

The most common way to spoil a test is to start too hard. Power above what you can sustain in the first minutes costs far more later than it gained. Riders who blow up halfway often record a lower average than a steady effort would have given.

Start a little below the power you think you can hold. For a 20-minute test, aim for about 105% of your current FTP estimate: 263 W for an FTP of 250 W. Settle in for the first 5 minutes. If you still feel controlled at 10 minutes, raise the power a few watts. Empty yourself in the last 2 or 3 minutes. A negative split (a slightly stronger second half) usually means you paced it well.

A ramp test doesn't need pacing: you hold each step until you can't. In ERG mode the trainer sets the power. Keep your cadence up as the steps get harder, because the test ends when you can no longer turn the pedals at the target.

## Turn the result into zones, and retest every 4–8 weeks {#after}

Enter the new FTP into the [power zone calculator](/tools/power-zones/), your training app and your bike computer straight away. Every %FTP target depends on it. FIT workout files store targets as a percentage of FTP, so a Garmin Edge uses the FTP set on the device, not the one in your app ([more on FIT](/guides/fit-workout-files/)).

A few percent of error matters. Threshold intervals at 95–100% of FTP are 238–250 W for a 250 W FTP. If a test reads 5% high (263 W), the same intervals become 249–263 W, and sessions you planned at threshold drift above it.

Many coaches retest every 4–8 weeks, often at the start of a new training block. Retest sooner if workouts stop matching how they feel: you finish threshold blocks with plenty in reserve, or you keep failing intervals you should complete. A lower result after a break, illness or a hard block is normal, and your zones should follow it down.

## Build the test as a workout {#build}

*This section describes the SurgeIQ Lab workout builder as of November 2026. Recheck the steps if the builder changes.*

You can build the 20-minute or 8-minute test in the [workout builder](/tools/workout-builder/) and download it as a FIT workout file for a bike computer:

1. Add a **warmup** step of about 20 minutes at 50–65% of FTP.
2. Add a **work** step of 5 minutes with **No target**, plus the instruction "All-out, evenly paced."
3. Add a **recovery** step of 10 minutes below 55% of FTP.
4. Add a **work** step of 20 minutes with **No target**, plus the instruction "Best even effort."
5. Add a **cooldown** step and download the FIT file.

"No target" leaves the effort open, so your bike computer records it without alerting you to a range. For the 8-minute test, replace steps 2–4 with two 8-minute no-target work steps and a 10-minute recovery between them. A ramp test is easier to run in a trainer app that controls a smart trainer in ERG mode.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **Can I estimate FTP without doing a test?** Yes, roughly. A hard, steady effort of 20 minutes or more from a recent race or ride gives a usable estimate with the same 95% factor, as long as you rode it all-out and evenly. Some bike computers and apps also estimate FTP from ride data. Those estimates are convenient but less controlled than a dedicated test.
- **How do I find my threshold without a power meter?** Use heart rate instead. A 30-minute test gives your lactate threshold heart rate (LTHR), and heart-rate zones are set as a percentage of it. The [heart rate zones guide](/guides/heart-rate-zones/) explains the test and the zones.
- **Why did my ramp test give a higher FTP than my 20-minute test?** A ramp test ends after a few minutes near your maximum, so strong short-term power raises the result. The 20-minute test leans more on sustained aerobic power. Neither number is wrong, but they aren't interchangeable. Pick one protocol and track that.
- **Should FTP be tested on a climb or on the flat?** Either works if the road lets you ride without stopping. Many riders produce a little more power climbing, because the steady resistance is easier to push against. Use the same kind of road each time.

## How this guide was written {#method}

The protocols follow their published sources: Allen and Coggan for the 20-minute test, TrainerRoad's ramp test documentation for the ramp, and Carmichael Training Systems for the 8-minute test. The evidence on accuracy comes from peer-reviewed studies of the 20-minute test. We found no comparable validation studies of the ramp or 8-minute conversions, and the guide says so. Worked examples use an FTP of 250 W, with figures rounded to the nearest watt. Zone boundaries match SurgeIQ Lab's power zone calculator. The workout-builder steps describe the builder as of November 2026. The ramp and 8-minute conversion factors come from each provider's own pages, checked in November 2026. Recheck both, because providers revise their protocols. This guide is general information, not an individual training plan or medical advice.

**Sources**
- Allen, H. & Coggan, A. *Training and Racing with a Power Meter* (VeloPress). Origin of FTP and the 20-minute test protocol.
- Valenzuela, P. L., Morales, J. S., Foster, C., Lucia, A. & de la Villa, P. (2018). Is the functional threshold power a valid surrogate of the lactate threshold? *International Journal of Sports Physiology and Performance*, 13(10), 1293–1298. https://doi.org/10.1123/ijspp.2018-0008
- Borszcz, F. K., Tramontin, A. F., Bossi, A. H., Carminatti, L. J. & Costa, V. P. (2018). Functional threshold power in cyclists: validity of the concept and physiological responses. *International Journal of Sports Medicine*, 39(10), 737–742. https://doi.org/10.1055/s-0044-101546 [VERIFY: author list]
- Borszcz, F. K., Tramontin, A. F. & Costa, V. P. (2019). Is the functional threshold power interchangeable with the maximal lactate steady state in trained cyclists? *International Journal of Sports Physiology and Performance*, 14(8), 1029–1035. https://pubmed.ncbi.nlm.nih.gov/30676826/
- Inglis, E. C., et al. (2020). Maximal lactate steady state versus the 20-minute functional threshold power test in well-trained individuals: "watts" the big deal? *International Journal of Sports Physiology and Performance*, 15. https://kar.kent.ac.uk/78757 [VERIFY: issue and pages]
- TrainerRoad: Ramp Test FAQs. https://support.trainerroad.com/hc/en-us/articles/360006903031-Ramp-Test-FAQs [VERIFY: 75% factor stated on the page]
- Carmichael Training Systems: FTP tests, how to perform 20-minute, 8-minute and ramp tests. https://trainright.com/ftp-tests-how-to-perform-20-minute-8-minute-and-ramp-tests/ [VERIFY: "higher of the two efforts × 0.90" wording]

**Next steps (NextSteps component)**
- Power zone calculator: turn your new FTP into zones in watts
- Workout builder: build the test and download it as a FIT file
- FTP and power zones: what FTP is and how zones follow from it

---

## Visual specs (infographic-designer)

Built from the site's own components and workout model, not static images. Palette from PRODUCT.md, direct labels, readable at 360 px, and alt text that states the takeaway.

1. **The three test profiles.**
   - *Primary message:* the three tests are shaped very differently, but each ends in one number you scale down to FTP.
   - *Form:* three stacked `WorkoutFigure` profiles on one shared time axis (minutes), built as `CanonicalStructure`s in a new `ftpTest.ts`.
   - *Shapes:* the 20-minute test is a warmup ramp, the 5-minute effort, the recovery, the 20-minute block and a cooldown. The ramp test is a short warmup, then one-minute steps. The 8-minute test is two 8-minute blocks with a 10-minute gap.
   - *Bar heights:* the worked example, so 105% of FTP for the 20-minute block, about 111% and 108% for the 8-minute blocks, and steps rising to 133% for the ramp. The test efforts are "No target" in the downloadable version; the figure uses these example powers so the bars have height.
   - *Colour:* effort blocks in warm #ffb84d / #ff9f5a, everything else muted.
   - *Labels:* each profile labelled with its conversion ("× 0.95", "best minute × 0.75", "higher effort × 0.90").
   - *Caption and alt:* "Three ways to find a 250 W FTP: 20 minutes at 263 W, a ramp peaking at 333 W for a minute, or 8 minutes at 278 W."
2. **Tested power vs FTP.**
   - *Primary message:* the shorter the test effort, the bigger the cut to reach FTP.
   - *Form:* horizontal bar chart, one row per test (20-min, 8-min, ramp), sorted by effort length, zero baseline, in watts.
   - *Bars:* each row shows the tested power bar (warm) with a vertical marker at 250 W FTP (green #9cff78), labelled "−5%", "−10%" and "−25%".
   - *Caption and alt:* "The same 250 W FTP comes from 263 W over 20 minutes, 278 W over 8 minutes, or 333 W for a minute."

A third visual for zone shift from a ±5% error was considered and left out, because the two-row example in "After the test" says it faster.

## SEO / AEO / GEO package

- **H1:** How to test your FTP. The answer is in the lede's first two sentences (~45 words) and quotes cleanly on its own.
- **Schema:** Article, BreadcrumbList and FAQPage come from `seo.ts` via the `PageMeta` entry and `faq`. Consider `HowTo` only for the "Build the test" steps. It's probably not worth it, since Google no longer shows HowTo rich results, and the visible ordered list already reads as steps.
- **Entities:** functional threshold power (FTP), 20-minute FTP test, ramp test, 8-minute test / CTS Field Test, Hunter Allen and Andrew Coggan, Carmichael Training Systems, TrainerRoad, lactate threshold, maximal lactate steady state (MLSS), lactate threshold heart rate (LTHR), ERG mode, FIT workout file, Garmin Edge.
- **Links out:** /tools/power-zones/, /tools/workout-builder/, /guides/fit-workout-files/, /guides/heart-rate-zones/, /guides/ftp-and-power-zones/ (NextSteps).
- **Links in (add on implement):**
  - `FtpAndZones.tsx` "Estimating FTP": one sentence after the list → "How to test your FTP compares the three tests".
  - `PowerZones.tsx`: change the hint "Not sure? See how FTP is estimated" to point at /guides/ftp-test/.
  - `WorkoutBuilder.tsx`: NextSteps entry "Build an FTP test".
  - `HeartRateZones.tsx`: power-meter cross-link near the LTHR test.
  - The /guides/ hub list.
- **PageMeta:** `{path: '/guides/ftp-test/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FTP test', '/guides/ftp-test/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- Check the four `[VERIFY]` source details: the Borszcz 2018 author list, the Inglis 2020 issue and pages, TrainerRoad's 75% wording, and CTS's "higher of the two" wording. If CTS averages the two efforts instead, change the table row and the worked example: 0.90 × 274.5 = 247 W.
- The claim "many riders hold less power indoors" is common coaching knowledge, not a cited study. Keep it hedged as written, or cut it.
