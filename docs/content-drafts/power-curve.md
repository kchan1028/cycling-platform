# Draft: How do I read a cycling power curve?

Status: draft for review (`/surgeiq-evergreen-content --draft`). Not in the site yet.

## Brief

- **Target question:** What is a power curve in cycling, and how do I read mine?
- **Reader:** a self-coached rider or coach with a few months of power data, who has seen a power curve (also called a power-duration curve or mean maximal power curve) in an app and wants to know what its shape means and whether a change between two periods is real.
- **Slug and path:** `power-curve`, `/guides/power-curve/`
- **Title (52 characters):** What Is a Power Curve? How to Read Yours in Cycling
- **Meta description (150 characters):** A power curve plots your best average power for every duration in a period. How to read its shape, compare two periods and spot gaps that aren't real.
- **SurgeIQ link:** the Performance page in SurgeIQ Lab accounts has a 90-day power curve from the rider's saved best efforts, drawn from 1 second to 2 hours on a log scale, with the previous 90 days as a dashed line. Picking a duration shows the watts in each period, the difference, a "New 180-day best" mark, and a link to the ride that set it. Accounts aren't open publicly, so the page says "part of SurgeIQ Lab accounts; that page says what's available".
- **Links out to SurgeIQ:** critical power and W′ (the model behind the right-hand side), FTP and power zones, FTP test, watts per kilogram, durability, indoor vs outdoor power, power zones calculator.
- **Links in (add on implement):** critical power guide (where it mentions best efforts), watts per kilogram guide, durability guide (fresh best vs best after work), FTP test guide.
- **Sources:** Pinot & Grappe 2011 (the record power profile of elite riders: hyperbolic, a "signature" that differs by rider type), Quod et al. 2010 (best efforts from races matched a lab power profile test for 60–600 s), Jones et al. 2010 (critical power and W′, the curve's shape beyond a few minutes).
- **Visual:** one chart: two power curves for an illustrative rider (last 90 days solid, previous 90 dashed), log time axis 5 s to 2 h, with the gain at 5–20 min and the false "loss" at 1 minute labelled; data table under it.

### Minto pyramid

```
Situation:    Most training apps draw a power curve from your rides, and riders look at it to see whether they are improving.
Complication: The curve only knows the efforts you actually rode hard, so dips and gains can come from what you
              did or didn't try, a bad power reading or a change of bike, not only from fitness.
Question:     What is a power curve, and how do I read mine?
Answer:       A power curve plots the best average power you held for every duration, from a second to hours,
              in a chosen period. Its left end shows sprint power, the middle your short hard efforts, and the
              right end how long you can hold a high pace. Comparing two periods shows where you changed, but a
              lower point only means something if you went all out for that duration in both.
Key line (order: what it is → how to read the shape → how to compare periods → when not to trust a point → keeping it honest):
  1. A power curve plots your best average power for every duration in a period.
     └ definition, why it always slopes down, worked rider at 1000 W / 5 s ... 210 W / 2 h
  2. Its shape shows what kind of rider you are.
     └ Pinot & Grappe 2011: sprinters highest at short durations, climbers and flat specialists at long ones
  3. Comparing two periods shows where your power changed.
     └ worked comparison: +15 W at 5 min, +12 W at 20 min
  4. A low point often means you didn't go all out for that duration, not that you lost fitness.
     └ the illustrative 1-minute "drop" of 50 W; spikes, power meter changes, indoor vs outdoor
  5. All-out efforts at a few key durations keep the curve honest.
     └ Quod 2010: race bests matched a lab test for 1–10 min; checklist; SurgeIQ Lab's curve
```

Vertical test: each point answers "how?" or "why?" of the one above. Horizontal test: definition, reading, comparison, caveats and method, with no overlap: 3 is how to compare, 4 is when a comparison misleads, 5 is what to do about it.

## Page copy

# What is a power curve?

**Lede:** A power curve plots the best average power you held for every duration in a chosen period, from a one-second sprint to a ride of several hours. The left end shows sprint power, the middle shows short hard efforts, and the right end shows how long you can hold a high pace. Comparing two periods shows where your power changed. A lower point only means you lost power if you went all out for that duration in both periods.

## A power curve plots your best average power for every duration in a period {#what}

For each duration, an app slides a window of that length across every ride in the period and keeps the highest average power it finds. Your best 5 minutes might come from a climb in one ride and your best 20 minutes from a time trial in another. Plotted together, those bests form one line, sometimes called a mean maximal power (MMP) or power-duration curve.

The line always slopes down from left to right. Any 10-minute stretch contains a 5-minute stretch with at least the same average, so your best 5 minutes can never be lower than your best 10. Apps draw the time axis on a log scale so that seconds, minutes and hours all fit.

Here are the bests of an illustrative rider over 90 days:

| Duration | Best average power |
|---|---|
| 5 seconds | 1,000 W |
| 30 seconds | 600 W |
| 1 minute | 400 W |
| 5 minutes | 305 W |
| 20 minutes | 260 W |
| 1 hour | 235 W |
| 2 hours | 210 W |

## The shape of the curve shows what kind of rider you are {#shape}

Read the curve in three parts:

- The left end, up to about 30 seconds, is sprint power: how hard you can jump out of a corner or contest a finish.
- The middle, from about 1 to 10 minutes, is short, hard efforts: an attack, a short climb, a bridge to a break.
- The right end, from 20 minutes up, is how long you can hold a high pace. Your best 20 to 60 minutes sits close to your threshold, which is why the curve is a cross-check on your FTP.

Julien Pinot and Frédéric Grappe followed 17 professional and elite riders through a season with power meters. Each rider's record curve had the same falling shape, but the details differed by rider type. Sprinters held the highest records at the short, high-power end, while climbers and flat-road specialists beat the sprinters at the longest durations. The authors called the curve a signature of a rider's capacities.

To compare yourself with heavier or lighter riders, divide by body weight. The same 260 W for 20 minutes is 3.7 W/kg for a 70 kg rider and 4.3 W/kg for a 60 kg rider.

Beyond a few minutes, the curve flattens toward a power you can hold for a long time without tiring quickly. That level is your critical power, and the extra work you can do above it is W′. Andrew Jones and colleagues describe how the two numbers fit this part of the curve.

## Comparing two periods shows where your power changed {#compare}

Lay this 90 days over the 90 before and read the gap at each duration. In the illustrative rider's case:

| Duration | Previous 90 days | Last 90 days | Change |
|---|---|---|---|
| 5 seconds | 990 W | 1,000 W | +10 W |
| 1 minute | 450 W | 400 W | −50 W |
| 5 minutes | 290 W | 305 W | +15 W |
| 20 minutes | 248 W | 260 W | +12 W |
| 2 hours | 215 W | 210 W | −5 W |

In this example the rider spent the block on threshold and VO2max intervals, which fits the gains at 5 and 20 minutes, and rode fewer long rides, which fits the small dip at 2 hours. Compare periods that are alike where you can: winter against last winter, or a build against the build before it. A race season against an off-season mostly shows what you did, not what you could do.

## A low point often means you didn't go all out, not that you lost fitness {#limits}

The curve only knows what you rode. The 50 W "drop" at 1 minute in the example came from a block with no hard one-minute efforts. Training intervals, group rides and races all fill different parts of the curve, so a quiet stretch at one duration can look like a loss.

When a point moves sharply, check these first:

- Did you ride all out for that duration in both periods? If not, the lower number is a missing effort.
- Is the best effort real? A power-meter spike can set a 5-second record far above anything you can repeat. Open the ride and look.
- Did your equipment change? A new power meter, a fresh calibration or a different bike can move every point a few percent.
- Was it indoors or outside? Many riders produce less power on a trainer than on the road, so a winter indoors can pull the right end down.

## All-out efforts at a few durations keep the curve honest {#measure}

You don't need a lab test. Max Quod and colleagues found that ten riders' best efforts from road races matched their laboratory power profile test for durations from 1 to 10 minutes. Hard riding fills the curve when it is genuinely all out.

1. Every few weeks, go all out at a few durations that matter to you: a sprint of 5 to 15 seconds, a 1-minute effort, a 5-minute effort and a 20-minute effort cover most of the curve.
2. Ride them fresh, after a warm-up, and on the same bike and power meter when you can.
3. Compare the curve over 90 days, not one week, so a single bad day doesn't decide the picture.
4. Open the ride behind any surprising best and check the power trace before you trust it.

In SurgeIQ Lab, the Performance page draws a 90-day power curve from your saved best efforts, from 1 second to 2 hours, with the previous 90 days as a dashed line. Pick a duration to see your watts in each period, the difference, whether it is a new best over 180 days, and the ride that set it. It is part of SurgeIQ Lab accounts; that page says what's available.

The curve shows fresh power. How much of it you keep late in a long ride is a separate question, covered in the durability guide.

Going all out is hard on the body. If you have a heart condition, are returning from illness or injury, or are unsure whether maximal efforts are safe for you, see a doctor first.

### FAQ (rendered as FAQPage)

- **Is a power curve the same as critical power?** No. The power curve is your measured bests at every duration. Critical power is a number fitted to part of that curve, roughly the efforts from 3 to 20 minutes, that estimates the power you can hold for a long time without tiring quickly.
- **How long a period should a power curve cover?** About 90 days is a common choice: long enough to include all-out efforts at several durations, short enough to show your fitness now. An all-time curve keeps old records that may not reflect your fitness today.
- **Why is my power curve lower indoors?** Many riders produce less power on a trainer than outdoors, because of heat in still air, a bike that doesn't move under you, and differences between a trainer's power reading and a power meter's. Compare indoor periods with indoor periods, or expect the winter curve to sit a little lower.

### Next steps

- Critical power and W′ (`/guides/critical-power-w-prime/`)
- Watts per kilogram (`/guides/watts-per-kilogram/`)
- FTP test (`/guides/ftp-test/`)

## Visual spec

**Chart: "Two power curves, one real change and one missing effort"**

- Purpose: show how to read a two-period comparison, including a false drop.
- Data: the comparison table above, plus 15 s (800 / 790 W), 3 min (345 / 330 W), 10 min (275 / 262 W) and 1 h (235 / 228 W). Last 90 days solid blue (#8ecbff), previous 90 dashed orange (#ff9f5a).
- Chart type: line chart, log x axis from 5 s to 2 h, y axis in watts. Label the 5–20 min gap "+12 to +15 W: real gain" and the 1-minute dip "−50 W: no all-out minute this block".
- Caption: "The illustrative rider gained 12 to 15 W from 5 to 20 minutes. The 1-minute dip comes from a missing effort, not lost fitness."
- Alt text: "Two power curves for an illustrative rider. The last 90 days sit 12 to 15 W above the previous 90 between 5 and 20 minutes, and dip 50 W at 1 minute because no all-out minute was ridden."
- Under it: a `details` "Chart data" table with both periods at every plotted duration.

Numbers check: the last-90-day bests from 3 to 20 minutes follow a critical power of 245 W and W′ of 18 kJ (245 + 18,000 ÷ seconds: 345, 305, 275 and 260 W). Every row of each curve falls as duration rises. 260 ÷ 70 = 3.7 W/kg and 260 ÷ 60 = 4.3 W/kg.

## Methodology ("How this guide was written")

Every rider and number in the examples is illustrative, and the 3 to 20-minute bests come from a critical power of 245 W and a W′ of 18 kJ so the curve has a realistic shape. The sources were checked on Europe PMC for authors, volume and pages. Pinot and Grappe studied 17 professional and elite riders, and Quod and colleagues studied ten well-trained young men, so neither describes every rider. Left out: detailed power-profile tables that rank riders by category, because they vary between coaches and sources. To recheck: the description of the SurgeIQ Lab Performance page if it changes.

## Sources

- Pinot, J. & Grappe, F. (2011). The record power profile to assess performance in elite cyclists. International Journal of Sports Medicine, 32(11), 839–844. https://doi.org/10.1055/s-0031-1279773 (the curve's shape and how it differs by rider type)
- Quod, M. J., Martin, D. T., Martin, J. C. & Laursen, P. B. (2010). The power profile predicts road cycling MMP. International Journal of Sports Medicine, 31(6), 397–401. https://doi.org/10.1055/s-0030-1247528 (race bests matched a lab test for 60–600 s)
- Jones, A. M., Vanhatalo, A., Burnley, M., Morton, R. H. & Poole, D. C. (2010). Critical power: implications for determination of V̇O2max and exercise tolerance. Medicine & Science in Sports & Exercise, 42(10), 1876–1890. https://doi.org/10.1249/MSS.0b013e3181d9cf7f (critical power and W′)

## Open questions

- Should the guide show W/kg on the chart as well as watts? The app's curve shows watts only, so the draft keeps watts and gives one W/kg example in the text.
- The indoor-power FAQ repeats a point from the indoor vs outdoor guide. On implement, link it there.
