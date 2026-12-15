# Draft: What is durability in cycling?

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** What is durability in cycling, and how do I measure mine?
- **Reader:** a self-coached rider or coach with a power meter who rides long events (road races, gran fondos, long group rides), knows FTP and their power curve, and has seen "durability" or "power after X kJ" in an analysis app.
- **Path:** `/guides/cycling-durability/` (kind `article`, crumbs Guides › Durability)
- **Title (55):** What Is Durability in Cycling? Power After Hours of Work
- **Meta description (139):** Durability is how much power you keep after hours of riding. How it's measured in kJ, what studies of pros show, and how to test your own.
- **Tools to act on it:** the public tools don't measure durability. The signed-in app's Performance and Lab pages show best 5-, 20- and 60-minute power after 1,000, 2,000 and 3,000 kJ beside the 90-day fresh best (`backend/training/services/best_efforts.py`, `performance.py`). Accounts aren't open publicly, so the page uses the training load guide's wording: tracking your own numbers is "part of SurgeIQ Lab accounts; that page says what's available". The workout builder is the free tool to link, for building a long ride with a hard effort late in it.
- **Overlap check:** no page mentions durability. `critical-power-w-prime`, `normalized-power`, `pacing-a-climb` and `road-race-vs-criterium` cover fresh-state measures and race demands; none covers how they decline with work done.
- **Worked-example rider:** 75 kg, fresh 20-minute best 250 W, so the numbers sit with the other guides.

### Minto pyramid

```
Situation:    Riders describe their ability with fresh numbers: FTP, a power curve,
              critical power. Those come from efforts done rested or early in a ride.
Complication: Long races are decided after hours of riding, when those numbers no
              longer hold, and two riders with the same FTP can fade very differently.
Question:     What is durability in cycling, and how do I measure mine?
Answer:       Durability is how much of your fresh power you keep after a lot of work.
              Measure it by comparing your best 5-, 20- or 60-minute power after a set
              amount of work (1,000, 2,000 or 3,000 kJ, or 15–45 kJ per kg) with your
              fresh best. Professionals lose roughly 2–10% after a long day, and the
              more successful ones lose less.
Key line (order: what → how it's measured → what studies show → measuring yours → limits):
  1. Fresh numbers describe the start of a long ride, not the end.
  2. Durability is measured as power after a set amount of work, counted in kilojoules.
  3. Even professionals lose power as work builds up, and the better ones lose less.
  4. You can measure your own with a hard effort late in a long ride, compared like
     with like.
  5. Durability is a young measure: what predicts it, and how to train it, isn't
     settled.
```

Vertical check: 1 answers "why does it matter?", 2 "how is it measured?", 3 "how big is the effect?", 4 "how do I find mine?", 5 "how far can I trust it?". Horizontal check: no point repeats another; together they answer what it is and how to measure it.

---

## Page copy

# What is durability in cycling?

**Lede:** Durability is how much of your fresh power you keep after hours of riding. It's measured by comparing your best power for a set duration, such as 5 or 20 minutes, after a set amount of work (often 1,000, 2,000 or 3,000 kJ) with your best for the same duration when fresh. Even professional cyclists lose a few percent after a long day, and in studies of pros the more successful riders lose less.

**Outline (aside):** Why it matters · How it's measured · What studies show · Measuring yours · Limits · Questions

## Fresh numbers describe the start of a long ride, not the end {#why}

FTP, critical power and a power curve are usually built from efforts done rested or early in a ride. They describe what you can do fresh. A road race or a long group ride is often decided after three or four hours, when those numbers no longer hold.

A 2021 review made this case for endurance sport in general. The physiological markers used to profile athletes, such as thresholds and the power they can hold, change during prolonged exercise, so a profile measured fresh can mislead pacing, training and performance prediction late in a long event. The authors proposed measuring "durability": when that decline starts and how large it is (Maunder et al., 2021).

For a rider, the practical question is simpler. Two riders with the same FTP can finish a hilly 100-mile ride very differently. Durability is the number that tells them apart.

## Durability is measured as power after a set amount of work {#measure}

The common field method counts work done in kilojoules (kJ). A power meter records it: one watt for one second is one joule, so 1,000 kJ is the work of riding 200 W for about 83 minutes. You then take your best power for a fixed duration that starts after that much work, and compare it with your best fresh power for the same duration.

How long it takes to reach each level depends on your average power, including the time you coast:

| Average power | 1,000 kJ | 2,000 kJ | 3,000 kJ |
|---|---|---|---|
| 150 W | 1 h 51 min | 3 h 42 min | 5 h 33 min |
| 180 W | 1 h 33 min | 3 h 5 min | 4 h 38 min |
| 220 W | 1 h 16 min | 2 h 32 min | 3 h 47 min |

Some studies scale the work to body weight instead, in kilojoules per kilogram. For a 75 kg rider, 1,000 kJ is about 13 kJ/kg and 3,000 kJ is 40 kJ/kg. Scaling makes riders of different sizes easier to compare; plain kilojoules are simpler for following one rider over time.

The result is usually expressed as a percentage of the fresh value. If your fresh 20-minute best is 250 W and your best 20 minutes after 2,000 kJ is 232 W, you kept 93% of it, a drop of 7%.

## Even professionals lose power as work builds up, and the better ones lose less {#studies}

The decline is measurable at every level studied, and it grows with the work done:

- In 112 professional riders followed over several seasons, best power for efforts from 10 seconds to 2 hours fell by 1.6–3.0% after 15 kJ/kg and by 6.0–9.7% after 45 kJ/kg. When fresh, WorldTour and ProTeam riders produced similar power; after the work built up, WorldTour riders held more, especially for efforts of 5 minutes or longer (Mateo-March et al., 2022).
- Twelve professional cyclists rode a 20-minute time trial fresh and again straight after about four hours of riding (around 40 kJ/kg). Average power fell from 386 W to 375 W, 2.9%, but the change ranged from an 8.5% loss to a 1.1% gain between riders (Valenzuela et al., 2023).
- In 26 professional riders across 85 seasons, the more successful climbers lost less of their 5- and 20-minute power after large amounts of work, and the more successful sprinters lost less of their 10-second and 1-minute power (van Erp et al., 2021).

The spread is the useful part. In the time-trial study, fresh lab measures didn't predict who would hold up: the size of the drop wasn't related to VO2max, ventilatory threshold, peak power in a lab test or recent training load (Valenzuela et al., 2023).

## You can measure your own with a hard effort late in a long ride {#yours}

You don't need a lab. Two ways work:

1. **From rides you already do.** Look for your best 5- and 20-minute power that started after 1,000 or 2,000 kJ, and compare it with your best fresh power for the same duration over the same few months. This works only if some long rides included real hard efforts late on; otherwise the "after" number reflects how hard you chose to ride, not what you could do.
2. **A planned test.** Ride a known effort fresh, such as a 20-minute climb or time trial, and repeat it on another day at the end of a long ride once you've done a set amount of work. Keep the course, conditions and food the same. This is the design of the time-trial study above.

Compare like with like: the same duration, from the same period of training, on similar terrain. A 20-minute effort on a climb and one on the flat can differ for reasons that have nothing to do with fatigue.

The <Link to="/tools/workout-builder/">workout builder</Link> can lay out a long ride with a hard block near the end, as a structured workout you can export to a bike computer. Tracking your durability from your own rides over time, as best power after 1,000, 2,000 and 3,000 kJ beside your fresh best, is part of <Link to="/accounts/">SurgeIQ Lab accounts</Link>; that page says what's available.

Hard efforts after hours of riding are demanding. Eat and drink as you would in an event, and check with a doctor first if you have a heart condition or other health concern.

## Durability is a young measure, and how to train it isn't settled {#limits}

The research is recent and mostly on professionals, so treat it with care:

- **Most data come from professionals.** The studies above are of professional riders. The method applies to anyone, but how much amateurs typically lose hasn't been described as well.
- **Kilojoules don't say how the work was done.** 2,000 kJ ridden steadily and 2,000 kJ full of surges are not the same load, and a simple work total treats them alike.
- **What predicts it is unclear.** In a lab study of 10 professionals, how much of their critical power they kept after five 8-minute efforts just above it was strongly related to peak power in a lab test (Spragg, Leo & Swart, 2023). In the field study above, the drop in time-trial power wasn't (Valenzuela et al., 2023). The <Link to="/guides/critical-power-w-prime/">critical power guide</Link> explains CP and W′ in a fresh state.
- **Training evidence is early.** In 30 under-23 professionals followed through a season, power after 2,000 kJ changed more across the season than fresh power. Time below the first ventilatory threshold was related to it, and a shift toward a more polarized distribution went with gains in 12-minute power after 2,000 kJ (Spragg et al., 2023). These were associations in one group, not a tested training plan.

What riders can reasonably take from this: long rides and the hard efforts within them are where durability shows, so it's worth measuring there rather than assuming fresh numbers hold. The <Link to="/guides/polarized-vs-pyramidal-training/">polarized vs pyramidal guide</Link> covers how riders split easy and hard training.

## Questions {#faq}

### Is durability the same as endurance?
Not quite. Endurance usually means being able to ride for a long time. Durability is narrower: how much of your fresh power you can still produce after a lot of work. Two riders can both finish a 5-hour ride, but one can still hold 95% of their fresh 20-minute power at the end and the other only 85%.

### Does durability matter for short races like criteriums?
Less. A one-hour criterium at an average of 250 W is about 900 kJ of work, below the first level most durability measures start at. Fatigue still builds in a crit, but it comes mostly from repeated hard surges rather than total work, which the critical power and W′ model describes better.

### Should I use kJ or kJ per kilogram?
Use plain kilojoules to track yourself over time, because your weight changes little from week to week. Use kJ per kilogram to compare riders of different sizes, as the research on professionals does: 3,000 kJ is about 55 kJ/kg for a 55 kg climber but 35 kJ/kg for an 85 kg rider.

---

## Visual spec

**Visual 1 (optional): time to reach each work level.**
- Purpose: show that 1,000 kJ comes early in a long ride and 3,000 kJ only after several hours, and that the clock depends on average power.
- Data: the table above, computed as kJ × 1,000 ÷ watts ÷ 60 for 150, 180 and 220 W. A data module (`durability.ts`) computes it, and a test pins the values.
- Chart: grouped horizontal bars (one group per average power, three bars for 1,000 / 2,000 / 3,000 kJ) in hours. Blue #8ecbff for 1,000, green #9cff78 for 2,000, warm #ffb84d for 3,000.
- Caption: "At 180 W average, 1,000 kJ comes after about an hour and a half and 3,000 kJ after more than four and a half hours."
- Alt text: "Bar chart of hours needed to reach 1,000, 2,000 and 3,000 kJ at 150, 180 and 220 W average power."

Recommendation: ship the table and skip the chart. The table already makes the point and reads well on a phone; a chart would repeat it.

## SEO / AEO package

- **Answer passage (first 60 words):** the lede.
- **H2s:** each is a claim and quotes cleanly on its own.
- **Entities:** durability, kilojoules (kJ), kJ/kg, FTP, critical power, power curve / record power profile, mean maximal power, WorldTour, ProTeam, VO2max, ventilatory threshold, polarized training.
- **FAQ (FAQPage JSON-LD):** endurance vs durability; criteriums; kJ vs kJ/kg. None repeats a body section.
- **Internal links out:** workout builder, accounts, critical power and W′, polarized vs pyramidal.
- **Internal links in (add at implement time):**
  - `critical-power-w-prime`, limits section: CP and W′ describe a fresh rider; link the durability guide for how they change after hours of work.
  - `normalized-power`: where it discusses long rides.
  - `road-race-vs-criterium`: road races are decided late, so link durability there.
  - Guides hub: training group.
- **Schema:** Article + BreadcrumbList + FAQPage.

## Methodology (for the `methodology` prop)

This guide draws on a review that defined durability for endurance sport (Maunder et al., 2021) and five studies of professional cyclists: a multi-season analysis of 112 riders' power profiles (Mateo-March et al., 2022), a field test of 20-minute time-trial power before and after a long ride (Valenzuela et al., 2023), an analysis of power after accumulated work and race success (van Erp et al., 2021), and two studies on what relates to durability (Spragg et al., 2023; Spragg, Leo & Swart, 2023). All are of professionals, and the training findings are correlations. The 75 kg rider, the 250 W and 232 W example and the time-to-kilojoule table are illustrative arithmetic, not data. Fuelling during long rides affects late-race power but is left out here. Recheck the sources if a review of durability training is published.

## Sources

1. Maunder, E., Seiler, S., Mildenhall, M. J., Kilding, A. E. & Plews, D. J. (2021). The importance of 'durability' in the physiological profiling of endurance athletes. *Sports Medicine* 51(8), 1619–1628. https://doi.org/10.1007/s40279-021-01459-0 (defines durability as the onset and size of decline during prolonged exercise)
2. Mateo-March, M., Valenzuela, P. L., Muriel, X., Gandia-Soriano, A., Zabala, M., Lucia, A., Pallares, J. G. & Barranco-Gil, D. (2022). The record power profile of male professional cyclists: fatigue matters. *International Journal of Sports Physiology and Performance* 17(6), 926–931. https://doi.org/10.1123/ijspp.2021-0403 (112 pros; 1.6–3.0% decline after 15 kJ/kg, 6.0–9.7% after 45 kJ/kg; WorldTour held more than ProTeam when fatigued)
3. Valenzuela, P. L., Alejo, L. B., Ozcoidi, L. M., Lucia, A., Santalla, A. & Barranco-Gil, D. (2023). Durability in professional cyclists: a field study. *International Journal of Sports Physiology and Performance* 18(1), 99–103. https://doi.org/10.1123/ijspp.2022-0202 (12 pros; 20-min TT 386 W fresh vs 375 W after ~4 h / 40 kJ/kg, −2.9%, range −8.5% to +1.1%; decline not related to lab measures)
4. van Erp, T., Sanders, D. & Lamberts, R. P. (2021). Maintaining power output with accumulating levels of work done is a key determinant for success in professional cycling. *Medicine & Science in Sports & Exercise* 53(9), 1903–1910. https://doi.org/10.1249/MSS.0000000000002656 (26 pros, 85 seasons; successful climbers and sprinters declined less in their specialist durations)
5. Spragg, J., Leo, P. & Swart, J. (2023). The relationship between training characteristics and durability in professional cyclists across a competitive season. *European Journal of Sport Science* 23(4), 489–498. https://doi.org/10.1080/17461391.2022.2049886 (30 U23 pros; fatigued power after 2,000 kJ varied more across the season; easy time and polarized shift associated with gains)
6. Spragg, J., Leo, P. & Swart, J. (2023). The relationship between physiological characteristics and durability in male professional cyclists. *Medicine & Science in Sports & Exercise* 55(1), 133–140. https://doi.org/10.1249/MSS.0000000000003024 (10 pros; CP measured fresh and after 5 × 8 min at 105–110% CP)

## Open questions

- The product angle relies on the signed-in app. If accounts open publicly before this ships, change the accounts sentence to point at the Lab page directly.
- The live critical power guide says SurgeIQ Lab "doesn't calculate critical power, W′ or W′ balance". The app now fits CP and W′ per rider and shows W′ balance on rides (FEATURE.md), so that sentence needs updating, in the same account-aware wording.
