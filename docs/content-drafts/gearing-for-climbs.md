# Draft: How to choose gearing for climbs

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** What gearing do I need for the climbs I ride?
- **Reader:** a road or gravel rider who struggles to turn the pedals on steep climbs, or is choosing a chainset or cassette for a hilly event. They know roughly what their gears are, and may know their FTP or W/kg.
- **Path:** `/guides/gearing-for-climbs/` (kind `article`, crumbs Guides › Gearing for climbs)
- **Title (53):** Gearing for Climbs: How Low Do Your Gears Need to Go?
- **Meta description (153):** Your climbing speed sets the gear you need. Work out speed from W/kg and gradient, pick a cadence you can hold, then find the chainring and cog to match.
- **Tools to act on it:** climb calculator (`/tools/climb-calculator/`) for speed on a gradient; gear calculator (`/tools/gear-calculator/`) for cadence in each gear.
- **Overlap check:** `GearCalculator.tsx` has a 3-sentence "Choosing gears for climbs" section; `ClimbCalculator.tsx` and `ClimbPacing.tsx` cover speed and pacing, not gearing; `Cadence.tsx` covers cadence and force. This guide connects them; each links here.

### Minto pyramid

```
Situation:    You ride hills and sometimes run out of easy gears, or you're choosing
              a chainset or cassette for a hilly ride.
Complication: Gearing advice usually quotes ratios or "compact vs standard" without
              saying how slowly you'll actually be going, which is what decides the gear.
Question:     What gearing do you need for your climbs?
Answer:       Work out your speed on the steepest sustained climb you ride, choose a
              cadence you can hold for that long, and pick an easiest gear that gives that
              cadence at that speed. Speed on a climb depends mostly on W/kg, so a rider
              at 2 W/kg needs a much easier gear than a racer on the same hill.
Key line (time order: the steps you'd follow):
  1. Your speed on the climb sets the gear you need, and W/kg sets your speed.
  2. Choose the cadence you want to hold, then work out the gear ratio that gives it.
  3. Easier gears come from a smaller chainring or a bigger cog, within what your
     drivetrain is specified for.
  4. A wider range costs bigger jumps between cogs, so check the steps as well as the
     easiest gear.
```

---

## Page copy

# Gearing for climbs: how low do your gears need to go?

**Lede:** Work out how fast you'll be going on the steepest climb you ride, decide what cadence you can hold for that long, and choose an easiest gear that gives that cadence at that speed. Speed on a climb depends mostly on watts per kilogram, so riders at different fitness levels need very different gearing: on an 8% climb in a 34 × 28 gear, a rider at 3 W/kg pedals at about 71 rpm, while a rider at 2 W/kg is down to about 48.

**Outline (aside):** Speed sets the gear · Choose a cadence · Easier gears · The trade-off · Questions

## Your speed on the climb sets the gear, and W/kg sets your speed {#speed}

On a climb, most of your power goes into lifting you and the bike, so speed follows mainly from power divided by total weight. The [watts per kilogram guide](/guides/watts-per-kilogram/) explains why. Gradient then decides how slow that is.

For a 75 kg rider on a 9 kg bike with 700 × 28 mm tyres, SurgeIQ Lab's climb model gives these speeds, and the cadence they mean in three common easiest gears:

| Climb | Power | Speed | 34 × 28 | 34 × 32 | 34 × 34 |
|---|---|---|---|---|---|
| 6% | 3 W/kg (225 W) | 13.9 km/h | 89 rpm | 102 rpm | 108 rpm |
| 8% | 3 W/kg | 11.0 km/h | 71 rpm | 81 rpm | 86 rpm |
| 10% | 3 W/kg | 9.0 km/h | 58 rpm | 66 rpm | 71 rpm |
| 6% | 2 W/kg (150 W) | 9.5 km/h | 62 rpm | 70 rpm | 75 rpm |
| 8% | 2 W/kg | 7.4 km/h | 48 rpm | 55 rpm | 58 rpm |
| 10% | 2 W/kg | 6.1 km/h | 39 rpm | 45 rpm | 47 rpm |

[VISUAL 1: cadence by gradient for the two riders]

The same 34 × 28 gear is comfortable for one rider and a grind for the other. That's why gearing advice that ignores your speed often misses. The [climb calculator](/tools/climb-calculator/) gives your own speed on any gradient; use the steepest climb you ride for more than a few minutes, not the average of your rides.

## Choose the cadence you want to hold, then find the gear that gives it {#cadence}

There is no single correct climbing cadence. When researchers measured seven professional riders in Grand Tours, they averaged about 71 rpm on long mountain climbs against about 90 rpm on flat stages (Lucía et al., 2001). The most economical cadence also depends on power output and on what's being measured (Ansley & Cangley, 2009). For most riders, a cadence you can hold steadily for the whole climb without grinding is a sensible target; the [cadence guide](/guides/cycling-cadence/) explains the trade between force and leg speed.

Once you have a speed and a cadence, the gear follows:

**gear ratio needed = speed (metres per minute) ÷ (cadence × wheel circumference in metres)**

The 2 W/kg rider on the 8% climb rides at 7.4 km/h, which is 123 metres a minute. To hold 70 rpm on a 2.13 m wheel, they need a ratio of about 123 ÷ (70 × 2.13) ≈ 0.83: for example 34 × 41 or 30 × 36. That's lower than a road double chainset with a typical road cassette reaches, which is why riders who climb steep roads at lower power often choose wider-range cassettes or the smaller chainrings found on gravel bikes.

The [gear calculator](/tools/gear-calculator/) does this for any setup: enter your chainrings, cassette and tyre size, set the cadence, and read off the speed in each gear.

## Easier gears come from a smaller chainring or a bigger cog {#options}

Gear ratio is chainring teeth divided by cog teeth, so there are two ways to make the easiest gear easier:

- **A smaller inner chainring.** Going from 36 to 34 teeth makes every gear on that ring about 6% easier. Chainsets have a minimum inner ring size set by their bolt pattern or design.
- **A bigger largest cog.** Going from 28 to 34 teeth lowers the easiest gear by about 18%. The rear derailleur limits how big a cog it can handle and how much total range (capacity) it can take up.

Before buying, check your rear derailleur's specified maximum cog and capacity, and whether a longer chain is needed. Manufacturers publish these limits, and going beyond them usually means a different derailleur.

## A wider range costs bigger jumps between cogs {#tradeoff}

A cassette has a fixed number of cogs, so spreading them over a wider range means bigger steps between them. On the gear calculator's example 11-speed 11–28 cassette, each shift changes the gear by 7% to 13%; on the example 11–34, by 8% to 18%, with the biggest jumps among the smallest cogs. Bigger steps make your cadence jump more on each shift, which matters most in fast group riding on flatter roads.

The gear calculator shows the step between each cog, so you can compare cassettes on both counts: how low the easiest gear goes, and how even the steps are where you ride most.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **Is a compact chainset enough for hilly rides?** It depends on your speed on the steepest climbs, not on the chainset alone. A compact (50/34) with a 28-tooth cog suits a rider climbing at around 3 W/kg on gradients up to about 8%. Riders who climb slower, or face longer and steeper roads, usually need a bigger largest cog as well.
- **Does a lower gear make climbing easier?** It makes each pedal stroke lighter, because you turn the cranks faster for the same speed. The power to climb at a given speed stays the same; a lower gear lets you produce it at a cadence you can sustain.
- **Should I stand up on steep climbs instead?** Standing lets you use your body weight for short, steep sections, and many riders alternate between sitting and standing. On a long climb, being able to sit at a sustainable cadence is what makes the climb manageable, which is what the right gearing provides.

## How this guide was written {#method}

Climb speeds come from SurgeIQ Lab's climb model (Martin et al., 1998), the same model as the [climb calculator](/tools/climb-calculator/), with its default drag, rolling resistance and drivetrain efficiency, no wind and steady power. Cadences and cog steps come from the [gear calculator](/tools/gear-calculator/)'s geometry and example cassettes, with a 700 × 28 mm tyre estimated at 2.13 m circumference. Real climbs vary in gradient, and real speeds vary with wind and surface. The cadence research covers professional riders and laboratory studies, so it describes what riders choose, not a target for any one rider. Drivetrain compatibility differs by manufacturer and model; check the published specifications for your parts. This guide is general information.

**Sources**
- Lucía, A., Hoyos, J. & Chicharro, J. L. (2001). Preferred pedalling cadence in professional cycling. *Medicine & Science in Sports & Exercise*, 33(8), 1361–1366. https://doi.org/10.1097/00005768-200108000-00018
- Ansley, L. & Cangley, P. (2009). Determinants of "optimal" cadence during cycling. *European Journal of Sport Science*, 9(2), 61–85. https://doi.org/10.1080/17461390802684325
- Martin, J. C., et al. (1998). Validation of a mathematical model for road cycling power. *Journal of Applied Biomechanics*, 14, 276–291.

**Next steps (NextSteps component)**
- Climb calculator: your speed on the steepest climb you ride
- Gear calculator: the cadence each gear needs at that speed
- Pacing a climb: how hard to ride it once you're geared for it

---

## Visual specs (infographic-designer)

1. **Cadence by gradient for two riders.**
   - *Primary message:* the same gear that's comfortable at 3 W/kg is a grind at 2 W/kg.
   - *Form:* a small line chart computed at render time from `fromPower` (climb.ts) and `cadenceFor` (gear.ts): x = gradient 4–12%, y = cadence in a 34 × 28 gear, two lines (3 W/kg warm #ffb84d, 2 W/kg blue #8ecbff). Direct labels, no legend.
   - *Caption and alt:* "In a 34 × 28 gear, a 3 W/kg rider still turns about 71 rpm on an 8% climb; a 2 W/kg rider is down to about 48."
   - *Optional:* a shaded 70–90 rpm band labelled "where many riders like to climb". It's a framing device, not a cited target; drop it if it reads as a prescription.

## SEO / AEO / GEO package

- **H1:** Gearing for climbs: how low do your gears need to go? The answer is in the lede's first sentence.
- **Schema:** Article, BreadcrumbList and FAQPage from `seo.ts` via `PageMeta` and `faq`.
- **Entities:** gear ratio, chainring, cassette, compact chainset, rear derailleur capacity, cadence, W/kg, gradient, climb calculator, gear calculator.
- **Links out:** /guides/watts-per-kilogram/, /tools/climb-calculator/, /guides/cycling-cadence/, /tools/gear-calculator/, /guides/pacing-a-climb/ (NextSteps).
- **Links in (add on implement):**
  - `GearCalculator.tsx` "Choosing gears for climbs": link to the full guide.
  - `ClimbCalculator.tsx`: a line after the results explainer.
  - `Cadence.tsx`: link near the climbing and low-cadence discussion.
  - `ClimbPacing.tsx`: a NextSteps entry.
  - The /guides/ hub "Racing" group, next to pacing a climb.
- **PageMeta:** `{path: '/guides/gearing-for-climbs/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Gearing for climbs', '/guides/gearing-for-climbs/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- **On implement, compute the numbers in the page** from `fromPower`, `cadenceFor`, `stepPct` and `CASSETTES` rather than typing them, and pin them with a test. (The ERG guide's meta-length slip is the reason to check lengths with the test before opening the PR.)
- **Coaching-practice claims, hedged:** "a cadence you can hold steadily" as the target, the compact FAQ's "up to about 8%" (consistent with the table: 71 rpm at 3 W/kg on 8% in 34 × 28), and the standing FAQ.
- **No product claims:** the guide names no brands or models and tells readers to check manufacturer specs for compatibility.
