# Draft: ERG mode vs slope mode on a smart trainer

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** Should you ride structured workouts in ERG mode or slope (SIM) mode on a smart trainer?
- **Reader:** a cyclist with a smart trainer who rides structured workouts indoors in an app such as Zwift. They know their FTP and zones, and want to know when to let the trainer hold the watts and when to turn ERG off.
- **Path:** `/guides/erg-vs-slope-mode/` (kind `article`, crumbs Guides › ERG vs slope mode)
- **Title (53):** ERG Mode vs Slope Mode: Riding Workouts on a Trainer
- **Meta description (153):** ERG mode holds your target watts for you; slope mode makes you hold them. When to use each for intervals, sprints and pacing, and how workout files set the watts.
- **Tools to act on it:** workout builder (`/tools/workout-builder/`); `.ZWO` / `.ERG` export comes with free accounts (coming soon, per `/accounts/`).
- **Overlap check:** `IntervalsOutdoors.tsx` contrasts trainer and road in two sentences; `Cadence.tsx` covers cadence and force; `FitWorkoutFiles.tsx` mentions .ZWO/.ERG in one bullet. None explains trainer modes. This guide links to all three.

### Minto pyramid

```
Situation:    You ride structured workouts on a smart trainer.
Complication: The trainer can either hold the target watts for you (ERG) or simulate a
              road and leave the watts to you (slope/SIM), and each one suits different
              parts of a workout.
Question:     Which mode should you use for structured workouts?
Answer:       Use ERG for steady intervals and recoveries at a set power, because the
              trainer holds the target whatever your cadence. Switch it off for sprints
              and short all-out efforts, for targets below the trainer's minimum, and
              when you want to practise pacing, because ERG reacts to cadence rather
              than effort.
Key line (structural: how each mode works, when to use ERG, when not to, what sets the watts):
  1. ERG sets resistance from your cadence to hold a target; slope mode sets it from a
     simulated gradient and your gear choice decides the watts.
  2. ERG suits steady work at a known target: endurance, sweet spot, threshold and
     longer VO2max intervals.
  3. Turn ERG off for sprints, efforts you need to pace yourself, and targets below the
     trainer's resistance floor.
  4. The workout file and the FTP the app uses decide the watts you ride.
```

---

## Page copy

# ERG mode vs slope mode: how to ride workouts on a smart trainer

**Lede:** Use ERG mode for steady intervals and recoveries at a set power: the trainer changes its resistance to hold the target whatever your cadence, so every interval lands on the number. Switch ERG off for sprints and short all-out efforts, for very easy targets below what the trainer can resist, and when you want to practise pacing, because in ERG the trainer reacts to your cadence rather than letting you decide the effort.

**Outline (aside):** How each mode works · When ERG helps · When to turn it off · What sets the watts · Questions

## ERG holds the target for you; slope mode leaves it to you {#modes}

A smart trainer can control its resistance in two main ways:

- **ERG mode** (from "ergometer"): the app sends a target in watts, and the trainer changes its resistance to match. Zwift's support documentation describes the rule: at a lower cadence the trainer adds resistance to hold the target, and at a higher cadence it reduces resistance. Road gradient doesn't affect resistance during ERG intervals.
- **Slope or SIM mode:** the trainer simulates the road. Resistance follows the virtual gradient, and the watts you produce depend on your gear and cadence, as they would outside.

Most trainers and apps also have a fixed **resistance** or **level** mode, where the brake stays at a set level and your power again depends on gear and cadence.

In ERG, cadence changes force, not power. Holding 225 W at 90 rpm takes about 24 N·m of torque at the cranks; at 60 rpm it takes about 36 N·m. The [cadence guide](/guides/cycling-cadence/) explains why. A side effect: if your cadence sags late in a hard interval, the trainer adds resistance, which makes the pedals heavier still. Zwift recommends a steady cadence or gradual changes for the smoothest ride.

## ERG suits steady work at a known target {#erg}

ERG does what a structured workout asks: it holds each step at its target and switches to the next on time. That makes it a good fit for:

- **Endurance and recovery steps**, where the hard part is staying easy.
- **Sweet spot and threshold intervals**, such as 3 × 15 min at 88–94% FTP. With an FTP of 250 W the target is about 228 W, and ERG keeps you there instead of drifting up on a fresh start or down as you tire.
- **Longer VO2max intervals**, such as 4 × 5 min at 105–110% FTP, where an even effort matters more than a fast start.

Because the trainer holds the power, you can concentrate on cadence, position and breathing. If an interval is too hard on the day, most apps let you scale the targets: Zwift's workout mode adjusts intensity by up to 25% either way while ERG is on.

## Turn ERG off for sprints, pacing practice and very easy targets {#off}

ERG adjusts resistance in response to cadence, which takes a moment. That works for steady efforts, but it fits badly in three situations:

- **Sprints and short all-out efforts.** In a sprint you want to choose the gear and the force yourself. Many structured workouts, including Zwift's, put sprints in free ride blocks, where ERG switches off automatically and you control the effort with gears and cadence.
- **Pacing practice.** Outdoors nothing holds the watts for you. Riding some intervals in slope or resistance mode, and hitting the targets yourself, practises the pacing you'll need on the road. The [pacing a climb](/guides/pacing-a-climb/) guide covers what to aim for.
- **Targets below the trainer's resistance floor.** Every trainer has a minimum resistance. If a recovery target is lower than that, the trainer can't reduce resistance enough, and power stays above the target. Zwift's example: a 60 W target on a trainer whose minimum is 65 W. Shifting to an easier gear brings the power down.

Riding without ERG doesn't make a workout less structured. You still follow the same steps and targets; you just hold them yourself.

## The workout file and the app's FTP decide the watts {#files}

Structured workouts reach trainer apps as files, and the two common formats store power differently:

| Format | How power is stored | What you ride |
|---|---|---|
| .ZWO (Zwift) | As a fraction of FTP, e.g. 0.90 | 90% of the FTP set in the app |
| .ERG | As absolute watts, e.g. 225 W | 225 W, whatever the app's FTP |

So the same workout can come out differently. If a 90% step is exported as .ERG from an FTP of 250 W, the file says 225 W. Exported as .ZWO and ridden in an app where your FTP is 240 W, the same step is 216 W. Keep the FTP the same everywhere you train, and re-export .ERG files after your FTP changes. The [FIT workout files guide](/guides/fit-workout-files/) explains the same issue for bike computers.

Both formats hold one power value per step and only support power targets. A workout written with ranges or heart rate targets has to be simplified to fit them.

### Getting a workout onto a trainer from SurgeIQ Lab

*This section describes SurgeIQ Lab as of November 2026. Recheck it if the export options change.*

- The free [workout builder](/tools/workout-builder/) downloads a FIT workout file for a bike computer.
- .ZWO and .ERG export is part of the [free accounts](/accounts/) that are coming soon. Those exports use the FTP confirmed in your profile, write power ranges at their midpoint, and flag steps the format can't hold, such as heart rate targets, rather than dropping them silently.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **Is ERG mode cheating?** No. ERG holds the power so you don't have to pace it, but your body still produces every watt. The training effect of an interval at a given power is the same; what you miss is practice at pacing, which is why many riders do some sessions without it.
- **Why does my power read higher than the target in ERG?** Usually the target is below the trainer's minimum resistance in that gear. Shift to an easier gear or a smaller chainring. If the power reading is unsteady instead, check that the app is reading power from one device, not mixing a power meter and the trainer.
- **Which gear should I use in ERG mode?** One that lets you hold your normal cadence comfortably, usually a middle gear. A bigger gear spins the flywheel faster, which smooths changes in resistance but makes very easy targets harder to reach; a small gear does the opposite.

## How this guide was written {#method}

Mode behaviour follows Zwift's support documentation on ERG mode, workout mode and compatible hardware; other apps and trainer makers describe the same principles, though controls and names differ. The torque figures come from power = torque × angular velocity, as in SurgeIQ Lab's cadence guide. File formats and SurgeIQ Lab's export behaviour come from SurgeIQ Lab's own exporter. We didn't find controlled studies comparing training outcomes in ERG and slope mode, so the guide makes no claim that one produces better results. The export options describe SurgeIQ Lab as of November 2026, and Zwift's settings can change; recheck both before revising this guide.

**Sources**
- Zwift Support: ERG Mode in Workouts. https://support.zwift.com/en_us/erg-mode-in-workouts-SkQJC8OEH
- Zwift Support: Workout Mode for Cycling. https://support.zwift.com/en_us/workout-mode-for-cycling-HkhS0S0F
- Zwift Support: Compatible Cycling Hardware. https://support.zwift.com/en_us/compatible-cycling-hardware-BkPlq7gr [VERIFY: SIM mode wording on the page]

**Next steps (NextSteps component)**
- Workout builder: build a session to ride indoors
- Cycling cadence: why the same watts feel different at different cadences
- Intervals outdoors: the same workout on the road

---

## Visual specs (infographic-designer)

1. **How force changes with cadence in ERG.**
   - *Primary message:* in ERG, power stays fixed while the force at the pedals changes with cadence.
   - *Form:* line chart, cadence 60–110 rpm on the x-axis; power flat at 225 W (warm #ffb84d) and crank torque falling from about 36 to 20 N·m (blue #8ecbff), computed from `torque()` in `cadence.ts`. Two y-axes would mislead, so draw two small stacked panels sharing the cadence axis.
   - *Caption and alt:* "In ERG the trainer holds 225 W: pedal faster and the force at the cranks drops; pedal slower and it rises."
2. **Same workout, two files.**
   - *Primary message:* .ZWO follows the app's FTP; .ERG is fixed watts.
   - *Form:* the table in "What sets the watts" may be enough. If a figure is wanted, draw one 90% step with `WorkoutFigure` twice, labelled 225 W (.ERG from FTP 250) and 216 W (.ZWO in an app set to FTP 240).

## SEO / AEO / GEO package

- **H1:** ERG mode vs slope mode: how to ride workouts on a smart trainer. The answer is in the lede's first sentence.
- **Schema:** Article, BreadcrumbList and FAQPage from `seo.ts` via `PageMeta` and `faq`.
- **Entities:** ERG mode, SIM mode, slope mode, resistance mode, smart trainer, Zwift, .ZWO, .ERG, FTP, cadence, torque, resistance floor, free ride block.
- **Links out:** /guides/cycling-cadence/, /guides/pacing-a-climb/, /guides/fit-workout-files/, /tools/workout-builder/, /accounts/, /guides/structured-workouts-outdoors/ (NextSteps).
- **Links in (add on implement):**
  - `IntervalsOutdoors.tsx` "Trainer vs road": link from "A smart trainer can even hold the watts for you".
  - `Cadence.tsx`: link near the force-vs-cadence section.
  - `FitWorkoutFiles.tsx`: the .ZWO/.ERG bullet.
  - `FtpTest.tsx`: the "A ramp test is easier to run in a trainer app … ERG mode" sentence.
  - The /guides/ hub "Structured training" group.
- **PageMeta:** `{path: '/guides/erg-vs-slope-mode/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('ERG vs slope mode', '/guides/erg-vs-slope-mode/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- **Product availability:** .ZWO/.ERG export is an account feature, and the public site lists accounts as coming soon. The guide says so and isolates it in the dated how-to. If accounts launch, update that section.
- **Sources are app documentation, not studies.** No controlled studies compare ERG and slope mode, and the guide says so. Only Zwift's pages were readable; Wahoo's support pages refused automated access. One `[VERIFY]` remains on the Compatible Hardware page's SIM-mode wording, which came from a search summary.
- **Coaching-practice claims, hedged:** ERG "takes a moment" to respond, sprints suit free ride or slope mode, and riding some sessions without ERG helps pacing. All are framed as practice or app behaviour.
- **FAQ "which gear" answer:** the flywheel-speed explanation is standard trainer behaviour but not from a cited source. Cut it if you'd rather keep only sourced claims.
- **Separate issue in a live guide:** `/guides/season-periodization/` says "In SurgeIQ Lab a plan runs up to 12 weeks" as if plans were open to everyone, but plans are part of the accounts listed as coming soon. Worth a one-line fix.
