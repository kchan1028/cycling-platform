# Draft: Why is my power lower indoors?

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** Why is my power lower on the indoor trainer than outdoors, and what should I do about it?
- **Reader:** a cyclist who trains with power both on a trainer and on the road, and finds the same effort gives fewer watts indoors, or that their indoor FTP test came out lower than expected.
- **Path:** `/guides/indoor-vs-outdoor-power/` (kind `article`, crumbs Guides › Indoor vs outdoor power)
- **Title (54):** Why Is My Power Lower Indoors? Indoor vs Outdoor Power
- **Meta description (151):** Many riders hold less power on a trainer than on the road, but not all. Why the gap happens, how big it can be, and how to set targets and test fairly.
- **Tools to act on it:** power zone calculator (`/tools/power-zones/`), FTP test guide (`/guides/ftp-test/`).
- **Overlap check:** `FtpTest.tsx` has one bullet ("Many riders hold less power indoors…"); `ErgVsSlope.tsx` covers trainer modes, not the gap. This guide covers the gap; both link here.

### Minto pyramid

```
Situation:    You train with power on a trainer and on the road.
Complication: The same effort often gives fewer watts indoors, so targets and test
              results don't carry across cleanly.
Question:     Why is power lower indoors, and what should you do about it?
Answer:       Many riders produce less power indoors, mostly because of heat without
              airflow, a bike that doesn't move under them, and less practice riding
              hard indoors; some riders show no gap at all. Cool the room, measure with
              the same power meter, and set indoor targets from an indoor test if your
              gap is consistent.
Key line (structural: how big the gap is, why it happens, what to do):
  1. The gap is real for many riders but varies widely, from none to large.
  2. Heat in still air is the biggest cause you can fix.
  3. Measurement, ride feel and familiarity explain much of the rest.
  4. Test where you train, cool the room, and keep indoor and outdoor numbers apart
     if they differ.
```

---

## Page copy

# Why is my power lower indoors?

**Lede:** Many riders produce less power on an indoor trainer than on the road, mainly because of heat in still air, a bike that doesn't move under them, and less practice riding hard indoors. The gap varies a lot between riders: studies have found anything from no average difference to over 20% at the same perceived effort. Cool the room with a strong fan, measure both places with the same power meter, and if your indoor numbers are consistently lower, set indoor targets from an indoor test.

**Outline (aside):** How big the gap is · Heat · Measurement, feel and habit · What to do · Questions

> **Health note:** hard efforts indoors in a hot room raise core temperature quickly. Use a fan, drink, and stop if you feel dizzy, sick or unusually hot.

## The gap is real for many riders, but its size varies widely {#gap}

Studies comparing the same riders indoors and outdoors don't agree on one number, because the gap depends on the rider, the test and the setup:

- **Large gap at the same effort.** Twelve recreational cyclists asked to ride 40 km at the same perceived effort averaged about 208 W outdoors and 163 W in the laboratory, about 27% more outdoors (Mieras et al., 2014).
- **Smaller gap in maximal tests.** Fourteen professional and Continental riders produced higher maximal power outdoors in efforts of 1 to 14 minutes, with critical power about 19 W higher outdoors. The size of the difference varied a lot from rider to rider (Lipski et al., 2022).
- **No average gap.** In 20-minute time trials by 20 competitive cyclists, indoor and outdoor power were nearly the same (280 vs 284 W), though outdoor power fluctuated much more (Jeffries et al., 2019). An earlier study of 40 km time trials also found no significant difference (Smith et al., 2001).
- **No average gap, large individual differences.** In 43 triathletes, FTP indoors and outdoors didn't differ on average, but individual differences were large, and riders who did most of their training indoors tended to do relatively better indoors (Kowalski et al., 2024).

So "you'll lose 5–10% indoors" is a guess about someone else. Your own gap is the one that matters, and it can only come from your own data.

## Heat in still air is the biggest cause you can fix {#heat}

Riding outdoors, you make your own wind: at 30 km/h the air moves past you at 30 km/h and carries heat away. On a trainer you're still, so sweat evaporates slowly and body temperature climbs faster at the same power.

The effect on performance is measurable. In a study of 12 cyclists riding a self-paced time trial in a warm room (32 °C), mean power was 232 W in still air and 247–250 W with air moving at 16 to 44 km/h, about 6% lower without airflow. Faster airflow than 16 km/h gave no further benefit (Bright et al., 2023). That study was done in the heat; in a cool room the effect will be smaller, but the principle is the same: the body gets rid of heat by moving air over the skin.

A strong fan pointed at your torso, a cool room, and a drink within reach are the cheapest ways to close part of the gap.

## Measurement, ride feel and habit explain much of the rest {#other}

Three other things widen or narrow the gap:

- **Different power meters.** A smart trainer's built-in power reading and the power meter on your bike are separate measurements and can read a few percent apart. In one laboratory comparison, some bike power meters read about 5% lower than a reference device in certain conditions (Bouillod et al., 2017). If you compare indoor and outdoor numbers, record both on the same power meter.
- **How the bike feels.** On the road the bike sways, you shift your weight and stand on climbs, and the bike keeps rolling between pedal strokes. On a trainer the bike is fixed and the resistance feels different. Professional riders in the Lipski study chose a cadence about 6 rpm higher indoors in some tests, a sign that riding indoors changes how riders produce power.
- **Habit and motivation.** Riders who train mostly indoors do relatively better there (Kowalski et al., 2024), and outdoors, terrain, wind and other riders push the pace without your noticing. At the same perceived effort, the riders in the Mieras study simply rode harder outside.

## Test where you train, cool the room, and keep the numbers apart if they differ {#do}

The aim is targets that feel right where you ride them:

1. **Use one power meter for both.** If your bike has a power meter, have your indoor app record from it rather than from the trainer, so the two settings are measured the same way.
2. **Cool the room** with a fan blowing on you, especially for intervals and tests.
3. **Test where you do most of your structured training.** The [FTP test guide](/guides/ftp-test/) covers keeping conditions the same from test to test.
4. **If your indoor numbers are consistently lower, keep two FTPs.** Say your road FTP is 250 W and an indoor test gives 237 W, about 5% lower. Threshold intervals at 95–100% of FTP would be 238–250 W indoors using the road number, which is too hard, or 225–237 W using the indoor number. The [power zone calculator](/tools/power-zones/) gives the zones for each.
5. **Check targets against feel and heart rate.** If an interval that should feel like threshold feels much harder indoors, the target is probably set from the wrong number.

Whichever number you use, keep it consistent, so a change in your results reflects a change in fitness rather than a change of setting.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **Should I use my indoor or outdoor FTP?** Use the FTP that matches where you ride the workout. If most of your structured work is indoors, base those targets on an indoor test. If the two tests come out within a few percent, one FTP is fine for both.
- **Is indoor training less effective?** No. The power you produce is what trains you, wherever you produce it. A lower indoor number just means the same training effect comes at slightly lower watts on the trainer, so set the targets to match.
- **Does ERG mode affect the gap?** ERG holds the target power, so it changes how a workout feels rather than how much power you can produce. If ERG targets set from your outdoor FTP feel too hard, the targets are too high for indoors. [ERG vs slope mode](/guides/erg-vs-slope-mode/) explains how the trainer sets resistance.

## How this guide was written {#method}

The findings come from peer-reviewed studies comparing the same riders indoors and outdoors, and from a study of airflow and performance in the heat. Each study is small, and they use different tests and riders, from recreational cyclists to professionals, so this guide reports their range rather than a single figure. We cite the power meter study, which tested one rider in specific conditions, only to show that two devices can disagree. Numbers in the FTP example are illustrative. This guide is general information, not individual training or medical advice.

**Sources**
- Mieras, M. E., Heesch, M. W. & Slivka, D. R. (2014). Physiological and psychological responses to outdoor vs. laboratory cycling. *Journal of Strength and Conditioning Research*, 28(8), 2324–2329. https://doi.org/10.1519/JSC.0000000000000384
- Lipski, E. S., Spindler, D. J., Hesselink, M. K. C., Myers, T. D. & Sanders, D. (2022). Differences in performance assessments conducted indoors and outdoors in professional cyclists. *International Journal of Sports Physiology and Performance*, 17(7), 1054–1060. https://doi.org/10.1123/ijspp.2021-0341
- Jeffries, O., Waldron, M., Patterson, S. D. & Galna, B. (2019). An analysis of variability in power output during indoor and outdoor cycling time trials. *International Journal of Sports Physiology and Performance*, 14(9), 1273–1279. https://doi.org/10.1123/ijspp.2018-0539
- Smith, M. F., Davison, R. C., Balmer, J. & Bird, S. R. (2001). Reliability of mean power recorded during indoor and outdoor self-paced 40 km cycling time-trials. *International Journal of Sports Medicine*, 22(4), 270–274. https://doi.org/10.1055/s-2001-13813
- Kowalski, T., Sadowska, D. & Wiecha, S. (2024). Differences between indoor and outdoor field cycling tests in triathletes are associated with training environment history and BMI. *Journal of Sports Medicine and Physical Fitness*, 64(10), 1039–1047. https://doi.org/10.23736/S0022-4707.24.15921-X
- Bright, F. M., Clark, B., Jay, O. & Périard, J. D. (2023). Influence of air velocity on self-paced exercise performance in hot conditions. *Medicine & Science in Sports & Exercise*, 55(8), 1382–1391. https://doi.org/10.1249/MSS.0000000000003168
- Bouillod, A., Pinot, J., Soto-Romero, G., Bertucci, W. & Grappe, F. (2017). Validity, sensitivity, reproducibility, and robustness of the PowerTap, Stages, and Garmin Vector power meters in comparison with the SRM device. *International Journal of Sports Physiology and Performance*, 12(8), 1023–1030. https://doi.org/10.1123/ijspp.2016-0436

**Next steps (NextSteps component)**
- FTP test: how to test fairly, indoors or out
- Power zone calculator: zones for each FTP
- ERG vs slope mode: riding workouts on a trainer

---

## Visual specs (infographic-designer)

1. **What the studies found.**
   - *Primary message:* the indoor–outdoor gap ranges from none to large, depending on the riders and the test.
   - *Form:* a dot chart, one row per study, x-axis "outdoor power above indoor, %", zero line emphasised. Each row shows the study's mean difference as a dot and is labelled with its riders and test ("12 recreational, 40 km at equal effort").
   - *Data from abstracts:* Mieras +27% (208 vs 163 W); Smith +3.0% (312 vs 303 W, not significant); Jeffries +1.4% (284 vs 280 W, not significant); Kowalski no mean difference (plot at 0 with a note on individual spread); Lipski +19 W critical power (show in watts, or get the mean from the paper for a percentage).
   - *Caption and alt:* "Five studies of the same riders indoors and out: one found 27% more power outside at equal effort; the others found small or no average differences, with large differences between individual riders."
2. **Airflow and power in the heat (optional).** Bars from Bright et al.: still air 232 W, 16 km/h 247 W, 30 km/h 250 W, 44 km/h 248 W, zero baseline. Caption: "In a 32 °C room, cyclists rode about 6% harder with air moving at 16 km/h than in still air; faster airflow added nothing more."

## SEO / AEO / GEO package

- **H1:** Why is my power lower indoors? The answer is in the lede's first sentence.
- **Schema:** Article, BreadcrumbList and FAQPage from `seo.ts` via `PageMeta` and `faq`.
- **Entities:** indoor trainer, smart trainer, power meter, FTP, critical power, time trial, airflow, heat strain, perceived exertion, ERG mode.
- **Links out:** /guides/ftp-test/, /tools/power-zones/, /guides/erg-vs-slope-mode/ (NextSteps).
- **Links in (add on implement):**
  - `FtpTest.tsx` "Same place" bullet: link "why power is often lower indoors".
  - `ErgVsSlope.tsx`: link from the FAQ or the files section.
  - `IntervalsOutdoors.tsx` "Trainer vs road": a sentence linking here.
  - The /guides/ hub "Structured training" group.
- **PageMeta:** `{path: '/guides/indoor-vs-outdoor-power/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Indoor vs outdoor power', '/guides/indoor-vs-outdoor-power/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- **Lipski's percentage:** the abstract gives +19 W for critical power but not the mean, so the copy states watts only, and the visual should show that row in watts unless the paper's mean is checked.
- **Left out:** Vinetti et al. (2023), a junior study where a field FTP test exceeded laboratory thresholds. It compares different tests, not the same test indoors and out.
- **Power meter study:** one rider, specific devices and conditions. It's used only to support "two devices can disagree"; the copy says "some" and "certain conditions" and names no brands.
- **Coaching-practice claims, hedged:** keeping two FTPs, "within a few percent, one FTP is fine", the FAQ on training effect, and recording from the bike's power meter.
- **Product claims:** none beyond links to the power zone calculator and existing guides.
