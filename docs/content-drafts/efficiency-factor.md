# Draft: What is Efficiency Factor in cycling?

Status: draft for review (`/surgeiq-evergreen-content --draft`). Not in the site yet.

## Brief

- **Target question:** What is Efficiency Factor (EF) in cycling, and how do I use it to see whether my aerobic fitness is changing?
- **Reader:** a self-coached rider or coach who rides with power and heart rate, has seen "EF" or "Efficiency Factor" in an app, and wants to know what a rising or falling number means.
- **Slug and path:** `efficiency-factor`, `/guides/efficiency-factor/`
- **Title (57 characters):** What Is Efficiency Factor in Cycling? Power per Heartbeat
- **Meta description (152 characters):** Efficiency Factor is normalized power divided by average heart rate. How to track it on similar easy rides, and why heat, intensity and fatigue move it.
- **SurgeIQ link:** in SurgeIQ Lab accounts, Sensor Trends shows Efficiency Factor for two periods, averaged per week or month with the number of rides behind each average, and Performance compares the last 28 days with the 28 before. Only rides with both normalized power and average heart rate count. Accounts aren't open publicly, so the page says "part of SurgeIQ Lab accounts; that page says what's available".
- **Links out to SurgeIQ:** aerobic decoupling (EF within one ride), normalized power, heart rate zones, indoor vs outdoor power, training load and fatigue, workout builder.
- **Links in (add on implement):** aerobic decoupling guide (#what: "Efficiency Factor tracks the same ratio across rides"), normalized power guide, heart rate zones guide (#lag).
- **Sources:** Friel/TrainingPeaks (definition and how coaches use it), Jeukendrup & VanDiemen 1998 (what moves the heart rate to power relationship in cyclists: drift, heat, altitude, position; submaximal heart rate can fall with overtraining), Lamberts et al. 2011 (power at a fixed heart rate was reliable and predicted performance in well-trained cyclists).
- **Visual:** one chart: Efficiency Factor on the same steady ride over eight weeks, rising from 1.33 to 1.40 with one low reading on a hot day.

### Minto pyramid

```
Situation:    Apps that read power and heart rate report Efficiency Factor, and riders want to know if theirs is going up.
Complication: The number changes with how hard the ride was, the weather and how tired you are, so a period
              average can fall while fitness improves, or rise while you are overreached.
Question:     What is Efficiency Factor, and how do I use it?
Answer:       Efficiency Factor is normalized power divided by average heart rate: watts per heartbeat for a
              ride. On the same kind of steady, easy ride, a slow rise over weeks suggests better aerobic
              fitness. Compare only similar rides, because intensity, heat and fatigue move the number too.
Key line (order: what it is → what a change means → what else moves it → how to track it):
  1. Efficiency Factor is normalized power divided by average heart rate.
     └ 180 W ÷ 135 bpm = 1.33; same power at 130 bpm = 1.38; 190 W at 135 bpm = 1.41
  2. A slow rise on the same steady ride suggests better aerobic fitness.
     └ Friel/TrainingPeaks; Lamberts 2011: power at fixed heart rate reliable (1.3–4.4% error) and predictive
  3. Intensity, heat and fatigue move it as well, so compare only like with like.
     └ easy 150 W/120 bpm = 1.25 vs tempo 220 W/150 bpm = 1.47; mixing rides drops a period average 1.47 → 1.36;
       Jeukendrup & VanDiemen 1998: drift, heat, altitude, position; lower submaximal HR in overtraining
  4. A repeated benchmark ride gives the cleanest trend.
     └ steps; eight-week chart; what SurgeIQ Lab shows
```

Vertical test: each point answers "how?" or "why?" of the one above. Horizontal test: definition, reading, caveats, method. Points 2 and 3 don't overlap: 2 is what a real change means, 3 is what else changes the number.

## Page copy

# What is Efficiency Factor in cycling?

**Lede:** Efficiency Factor (EF) is your normalized power divided by your average heart rate: how many watts you produced for each heartbeat on a ride. On the same kind of steady, easy ride, a slow rise over weeks suggests your aerobic fitness is improving. Compare only similar rides, because how hard you rode, the heat and fatigue all move the number too.

## Efficiency Factor is normalized power divided by average heart rate {#what}

`Efficiency Factor = normalized power ÷ average heart rate`

Ride 90 minutes at an easy, steady effort with a normalized power of 180 W and an average heart rate of 135 bpm, and your EF is 180 ÷ 135 = 1.33 W per beat.

- Same 180 W a few weeks later at 130 bpm: 180 ÷ 130 = 1.38
- 190 W at the same 135 bpm: 190 ÷ 135 = 1.41

Either way, you're getting more power for each beat. Normalized power is used rather than average power because it accounts for surges, which cost more than their average suggests. The normalized power guide explains how it's worked out. On a steady ride the two are almost the same.

Aerobic decoupling uses the same ratio within a single ride, comparing the first half with the second. Efficiency Factor compares whole rides with each other over weeks.

## A slow rise on the same steady ride suggests better aerobic fitness {#read}

Joe Friel's TrainingPeaks article describes using it on steady, aerobic workouts below threshold, compared over several weeks. If the rides are alike and EF climbs, you are producing more power at the same heart rate, or the same power at a lower one.

Lab research supports watching that relationship. Robert Lamberts and colleagues had well-trained cyclists ride at fixed heart rates and measured their power. Power at a set heart rate repeated closely from test to test, with a typical error of 1.3 to 4.4%, and it related well to their peak power and 40 km time-trial results.

Expect slow change. EF on the same ride usually moves by a few hundredths over weeks, so one ride's number means little. Look at the trend.

## Intensity, heat and fatigue move it as well, so compare like with like {#compare}

The number isn't fixed for a given fitness. Heart rate doesn't rise in step with power, because even at rest your heart beats. So harder rides give a higher EF:

| Ride | Normalized power | Average heart rate | Efficiency Factor |
|---|---|---|---|
| Easy endurance | 150 W | 120 bpm | 1.25 |
| Tempo | 220 W | 150 bpm | 1.47 |

That means an average over a month depends on which rides went into it. Take four tempo rides at 1.47. Add four easy rides at 1.25, and the month's average drops to 1.36 with no change in fitness.

Other things move heart rate at the same power. Asker Jeukendrup and Arnoud VanDiemen list them for cyclists: heart rate drifts up over a long ride, more so in heat or at altitude, and riding position changes it too. Fatigue can push the number either way. Their review notes that heart rate at a given effort can fall in overtrained athletes, so a rising EF during a hard block with poor sleep and heavy legs is a reason to rest, not to celebrate.

Before you read a change as fitness, check the ride against these:

- Was the ride the same kind: similar power, duration and terrain?
- Was it hot, humid or at altitude, or indoors without a fan?
- Were you tired, short on sleep, ill, or full of caffeine?
- Did the heart rate strap read cleanly from the start?

## A repeated benchmark ride gives the cleanest trend {#track}

Choose one ride you can repeat every week or two, and keep everything else about it as similar as you can:

1. Ride 60 to 90 minutes at a fixed, easy power, such as the top of Zone 2, on the same route or trainer setup.
2. Keep it steady: no hard climbs, sprints or long stops.
3. Ride it rested, at a similar time of day, and in similar conditions. Indoors, use a fan and keep the room temperature the same.
4. Write down the EF and watch the trend over six to eight weeks, not single rides.

[Chart: the same ride over eight weeks, EF rising from 1.33 to 1.40, with a dip on a hot day.]

The workout builder can turn the benchmark ride into a single steady block, so the power target never changes between rides. That leaves heart rate as the only thing that moves, which is what you want to watch.

In SurgeIQ Lab, Sensor Trends shows Efficiency Factor for two periods side by side, averaged by week or month, with the number of rides behind each average. Performance compares the last 28 days with the 28 before. Only rides with both normalized power and average heart rate count, and because the averages mix every ride in a period, the page reminds you to compare rides of similar intensity and duration. It is part of SurgeIQ Lab accounts; that page says what's available.

This guide is general information, not a training plan or medical advice. Heart rate that is unusually high or low for an easy effort, especially with chest pain, dizziness or unusual breathlessness, is a reason to stop and see a doctor.

### FAQ (rendered as FAQPage)

- **What is a good Efficiency Factor in cycling?** There isn't one number to aim for. EF depends on your heart rate range, how hard the ride was and the conditions, so two riders' numbers can't be compared. What matters is your own trend on the same kind of ride.
- **Should I use average power or normalized power for Efficiency Factor?** Normalized power is the usual choice, because it accounts for surges that cost more than their average. On a steady ride the two are nearly the same, so either works as long as you always use the same one.
- **How is Efficiency Factor different from aerobic decoupling?** Efficiency Factor compares whole rides over weeks. Aerobic decoupling compares the first and second halves of one ride, to see how much your power per heartbeat fades as the ride goes on.

### Next steps

- Aerobic decoupling (`/guides/aerobic-decoupling/`)
- Normalized power (`/guides/normalized-power/`)
- Workout builder (`/tools/workout-builder/`)

## Visual spec

**Chart: "The same ride over eight weeks"**

- Purpose: show that EF on a repeated ride rises slowly, and that one hot day can break the trend.
- Data: 180 W normalized power each week; heart rate 135, 134, 134, 132, 138 (hot day), 131, 130, 129 bpm; EF 1.33, 1.34, 1.34, 1.36, 1.30, 1.37, 1.38, 1.40 (180 ÷ heart rate, two decimals).
- Chart type: line with points, x = week 1–8, y = EF from 1.25 to 1.45. Week 5 marked in warm orange (#ff9f5a) and labelled "Hot day"; the rest in blue (#8ecbff).
- Caption: "An illustrative benchmark ride at 180 W. EF rose from 1.33 to 1.40 over eight weeks; the dip in week 5 came from a hot day, not lost fitness."
- Alt text: "Line chart of Efficiency Factor on the same 180 W ride over eight weeks, rising from 1.33 to 1.40, with a single low point of 1.30 in week 5 on a hot day."
- Under it: a `details` "Chart data" table with week, heart rate and EF.

Numbers check: 180 ÷ 135 = 1.333, 180 ÷ 130 = 1.385, 190 ÷ 135 = 1.407, 150 ÷ 120 = 1.25, 220 ÷ 150 = 1.467, (4 × 1.47 + 4 × 1.25) ÷ 8 = 1.36, 180 ÷ 129 = 1.395, 180 ÷ 138 = 1.304.

## Methodology ("How this guide was written")

The definition and how coaches use Efficiency Factor come from Joe Friel's TrainingPeaks article. What moves heart rate at a given power in cyclists comes from Jeukendrup and VanDiemen's review, and the evidence that power at a fixed heart rate is repeatable and tracks performance comes from a study of 17 well-trained cyclists by Lamberts and colleagues. No study we found tests Efficiency Factor itself as a measure of fitness, so treat it as a coaching tool. Every rider and number in the examples is illustrative. How SurgeIQ Lab shows Efficiency Factor was checked against the app. To recheck: the description of Sensor Trends and Performance if they change.

## Sources

- Joe Friel, TrainingPeaks: Efficiency Factor and Decoupling. https://www.trainingpeaks.com/blog/efficiency-factor-and-decoupling/ (definition, steady aerobic rides, comparing similar workouts over weeks)
- Jeukendrup, A. & VanDiemen, A. (1998). Heart rate monitoring during training and competition in cyclists. Journal of Sports Sciences, 16(Suppl), S91–S99. https://doi.org/10.1080/026404198366722 (drift, heat, altitude and position change the heart rate to power relationship; submaximal heart rate can fall with overtraining)
- Lamberts, R. P., Swart, J., Noakes, T. D. & Lambert, M. I. (2011). A novel submaximal cycle test to monitor fatigue and predict cycling performance. British Journal of Sports Medicine, 45(10), 797–804. https://doi.org/10.1136/bjsm.2009.061325 (power at fixed heart rates was reliable and related to performance)

## Open questions

- The TrainingPeaks article's page title carries a year ("Ultimate 2026 Guide"). Cite it by its heading, "Efficiency Factor and Decoupling", so the source label stays evergreen.
- Performance averages EF as total normalized power over total heart rate for the 28 days, while Sensor Trends averages each ride's EF. The draft doesn't go into this; the two can differ slightly.
