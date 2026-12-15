# Draft: Watts per kilogram (W/kg) in cycling

Status: draft for review (mode `--draft`). Not in the site yet.

## Brief

- **Target question:** What is watts per kilogram in cycling, and when does it matter?
- **Reader:** a self-coached cyclist with a power meter or smart trainer who has an FTP number and has seen W/kg on their head unit, in an app or in a group-ride argument. They know what FTP is; they may not know when W/kg stops being useful.
- **Path:** `/guides/watts-per-kilogram/` (kind `article`, crumbs Guides › Watts per kilogram)
- **Title (46):** Watts per Kilogram (W/kg) in Cycling Explained
- **Meta description (151):** What W/kg is, why it predicts climbing speed but not flat speed, how FTP W/kg ratings work, and how to raise yours without putting your health at risk.
- **Tools to act on it:** climb calculator (`/tools/climb-calculator/`), power zone calculator (`/tools/power-zones/`)
- **Overlap check:** `FtpAndZones.tsx` has a 3-sentence W/kg section and `ClimbCalculator.tsx` has "Why W/kg decides most climbs". Neither covers which power/mass to use, where W/kg stops mattering, ratings, or raising it. This guide goes deeper; both pages link to it rather than repeat it.

### Minto pyramid

```
Situation:    You know your FTP and your weight, and W/kg shows up everywhere riders compare themselves.
Complication: The same number gets used for climbing, flat speed and "how good am I", and it only answers some of those.
Question:     What is W/kg, and when does it actually matter?
Answer:       W/kg is your sustained power divided by your body weight. It predicts speed on climbs, where most
              of your power lifts you against gravity, but on flat roads absolute watts and aerodynamics decide,
              so use it to compare yourself over time and to judge climbs, not as a universal fitness score.
Key line (structural order: what it is → where it applies → where it doesn't → how to read it → how to raise it):
  1. W/kg is only meaningful when you say which power and which weight.
  2. On climbs it predicts speed because gravity takes most of the power.
  3. On the flat, absolute watts and drag matter more, so a heavier rider isn't at a disadvantage.
  4. Rating tables are rough bands; your own trend tells you more.
  5. You can raise W/kg with more power or less mass, and power is the safer lever.
```

---

## Page copy

# Watts per kilogram (W/kg) in cycling explained

**Lede:** Watts per kilogram (W/kg) is the power you can sustain divided by your body weight. It is the best single predictor of how fast you climb, because on a steep road most of your power goes into lifting you and the bike. On flat roads it predicts much less: there, absolute watts and aerodynamics decide. Use it to track your own climbing fitness and to plan climbs, not to rank yourself against everyone else.

**Outline (aside):** Which power, which weight · Why it decides climbs · Where it stops mattering · Reading W/kg ratings · Raising your W/kg · Questions

## W/kg only means something when you say which power and which weight {#which}

A W/kg figure is a ratio, so it changes with both halves. A rider with a 250 W FTP who weighs 60 kg is at 4.17 W/kg. The same rider's best 5-minute power might be 5.5 W/kg and their 5-second sprint over 15 W/kg. All three are "their W/kg".

- Power: when riders quote one number, they usually mean FTP divided by weight. Shorter efforts (5 minutes, 1 minute) give higher numbers and matter for short climbs and attacks. Say which one you mean. (See [FTP and power zones](/guides/ftp-and-power-zones/) for how FTP is estimated.)
- Weight: W/kg uses body weight, but a climb doesn't care where the mass is. The bike, bottles and kit all have to go up the hill too. Physics works on **total system mass**.

That second point changes comparisons. Take two riders on 8 kg bikes:

| | Rider A | Rider B |
|---|---|---|
| FTP | 250 W | 300 W |
| Body weight | 60 kg | 80 kg |
| W/kg (body) | 4.17 | 3.75 |
| W/kg (body + bike) | 3.68 | 3.41 |

By body weight A has 11% more W/kg than B. By total mass the gap is 8%. On a 10% climb in the model below, A finishes about 6.5% faster, closer to the total-mass figure. A fixed bike weight is a bigger share of a light rider's total, which slightly narrows the light rider's edge.

## On climbs W/kg predicts speed, because gravity takes most of the power {#climbs}

Your power goes three places: lifting rider and bike against gravity, overcoming tyre rolling resistance, and pushing air aside. Air drag rises with the square of speed, so it dominates when you're fast. On a climb you're slow and fighting gravity, so the split flips.

Using SurgeIQ Lab's [climb calculator](/tools/climb-calculator/) model for Rider A holding 250 W over 8 km:

| Gradient | Gravity | Rolling | Air |
|---|---|---|---|
| 0% | 0% | 13% | 87% |
| 4% | 68% | 8% | 24% |
| 7% | 85% | 6% | 9% |
| 10% | 92% | 5% | 4% |

[VISUAL 1: power split by gradient]

Once gravity takes 80–90% of the power, climbing speed is almost a straight function of watts divided by total mass. That's why, on that 7% climb, Rider A finishes about 1 minute 30 seconds ahead of Rider B despite producing 50 W less.

## On the flat, absolute watts and drag decide {#flat}

Put the same two riders on flat road and the result reverses. Over 8 km at 0%, Rider B's extra 50 W makes them about 44 seconds faster. Weight barely matters on the flat; it only adds a little rolling resistance. What matters is watts against air drag, and drag depends on frontal area and position, not body weight.

[VISUAL 2: time gap between the riders by gradient]

In this example the riders are level at about a **3% gradient**. Below it, the stronger, heavier rider is faster; above it, the higher-W/kg rider is. The crossover is specific to these riders: it assumes the same drag area for both, and a bigger rider usually has a larger frontal area, which would favour the lighter rider a little sooner. Wind, drafting and pacing move it too.

So W/kg is the right number for climbs and hilly races. For time trials, flat road races and pulling on the front of a group, absolute watts (and watts per unit of drag area) tell you more. In a bunch, drafting reduces everyone's air resistance, which is one reason a heavier, more powerful rider can sit in on the flat and still struggle on a long climb.

## W/kg rating tables are rough bands; your own trend tells you more {#ratings}

Rating tables group FTP W/kg into broad levels. Garmin's device manuals publish one, based on Hunter Allen and Andrew Coggan's *Training and Racing with a Power Meter*:

| Rating | Men (FTP W/kg) | Women (FTP W/kg) |
|---|---|---|
| Superior | 5.05 and above | 4.30 and above |
| Excellent | 3.93–5.04 | 3.33–4.29 |
| Good | 2.79–3.92 | 2.36–3.32 |
| Fair | 2.23–2.78 | 1.90–2.35 |
| Untrained | below 2.23 | below 1.90 |

[VISUAL 3: rating bands as a scale]

Other published versions of the Coggan power profile use different cut-offs, so treat any band as approximate. These tables also inherit every error in the FTP estimate: a test that reads 5% high moves you up the table without changing how fast you climb.

The more useful comparison is with yourself. If your FTP W/kg rises from 3.2 to 3.5 over a season, you will climb faster on the same hills, whatever band that falls in. The [power zone calculator](/tools/power-zones/) shows your W/kg at FTP each time you update your FTP.

## You can raise W/kg with more power or less mass, and power is the safer lever {#raise}

On a climb, a kilogram is a kilogram, whether it's on you or on the bike. For a 70 kg rider holding 245 W (3.5 W/kg) on an 8 km, 7% climb with an 8 kg bike, the model gives:

| Change | Time saved |
|---|---|
| Baseline: 34:01 | |
| 1 kg less body weight | about 22 s |
| 1 kg less bike weight | about 22 s |
| 3.5 W more power | about 26 s |

On this climb, 1 kg is worth about 3 W.

Power comes from consistent training: building aerobic endurance, then adding threshold and VO2max work. [Endurance, threshold and VO2max](/guides/endurance-threshold-vo2/) explains each type, and the [workout builder](/tools/workout-builder/) turns them into structured sessions.

Mass is where riders get hurt. Under-fuelling to make weight can lead to Relative Energy Deficiency in Sport (REDs), which the International Olympic Committee links to lost bone density, hormonal disruption, illness, injury and *lower* performance. A lighter rider who can't recover or hold power has not improved their W/kg in any way that counts. If you want to change body composition, do it slowly, fuel your training, and talk to a doctor or a registered sports dietitian first. A lighter wheelset costs money but carries none of that risk.

## Questions {#faq}

(FAQ, rendered on the page and as FAQPage data. Only questions the body doesn't answer outright.)

- **How do I calculate my W/kg?** Divide your power in watts by your body weight in kilograms. For FTP W/kg, use your FTP: 250 W ÷ 70 kg = 3.57 W/kg. If you weigh yourself in pounds, divide pounds by 2.205 to get kilograms first.
- **Should I use my weight with or without the bike?** Quote W/kg with body weight, because that's the convention, so it's comparable. When estimating climb times, use total mass (rider, bike and kit), as the climb calculator does.
- **Is W/kg useful for indoor training?** Indoors there's no gravity or air resistance to fight, so W/kg doesn't change how hard a workout feels. It's still useful as a fitness measure, and many indoor apps use it to set virtual speed on simulated climbs.

## How this guide was written {#method}

Times and power splits come from SurgeIQ Lab's climb model (Martin et al., 1998), the same model behind the [climb calculator](/tools/climb-calculator/): drag area 0.4 m², rolling resistance 0.005, air density 1.2 kg/m³, drivetrain efficiency 97.5%, no wind, steady power and equal drag area for both riders. Real rides differ with wind, drafting, road surface and pacing. The rating bands are Garmin's published table, checked in November 2026; recheck it before republishing, since manufacturers revise these tables. This guide is general information, not individual training or nutrition advice.

**Sources**
- Martin, J. C., et al. (1998). Validation of a mathematical model for road cycling power. *Journal of Applied Biomechanics*, 14, 276–291.
- Garmin: FTP Ratings (owner's manual appendix), https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-1F58FA8E-09FF-4E51-B9B4-C4B83ED1D6CE.html, citing Allen, H. & Coggan, A., *Training and Racing with a Power Meter* (VeloPress, 2010).
- Mountjoy, M., et al. (2023). 2023 International Olympic Committee's (IOC) consensus statement on Relative Energy Deficiency in Sport (REDs). *British Journal of Sports Medicine*, 57(17), 1073–1097. [VERIFY: volume/pages before publishing]

**Next steps (NextSteps component)**
- Climb calculator: what your W/kg means on a real climb
- Power zone calculator: your zones in watts and your W/kg at FTP
- FTP and power zones: how FTP is estimated, and its limits

---

## Visual specs (infographic-designer)

All charts are built from `climb.ts` output at render time, not hard-coded images, in the site's chart style (see `LoadChart.tsx`). Palette from PRODUCT.md; direct labels, no legends where avoidable; readable at 360 px.

1. **Power split by gradient.** *Primary message:* as the road steepens, gravity takes over the power budget. *Form:* horizontal 100% stacked bars (part of a whole), one bar per gradient (0, 4, 7, 10%), segments gravity / rolling / air labelled with %. Gravity in warm #ffb84d, air in blue #8ecbff, rolling in muted #828d9d. *Caption:* "At 7% and steeper, more than 80% of your power lifts you and the bike; on the flat almost 90% pushes air." *Alt:* same as caption.
2. **Time gap by gradient.** *Primary message:* the heavier, stronger rider wins on the flat; the higher-W/kg rider wins once the road tilts past about 3%. *Form:* line chart (change across a continuous variable), x = gradient 0–10% in 0.5% steps, y = Rider B's time minus Rider A's in seconds, zero line emphasised, regions labelled "B faster" / "A faster", crossover annotated at ~3%. Data: −44 s at 0%, −2 s at 3%, +19 s at 4%, +90 s at 7%, +156 s at 10% (full series from `fromPower`). *Caption:* "Same two riders, 8 km at each gradient: 50 extra watts win the flat; 0.4 W/kg more wins the climbs." *Alt:* states the crossover and the two end values.
3. **Rating bands.** *Primary message:* bands are wide and approximate. *Form:* two horizontal band scales (men, women) on a shared W/kg axis 1.5–6, like `ZoneScale`, with band edges labelled; optional marker for the reader's W/kg if passed from the power zone calculator. *Caption:* "Rating bands from Garmin's table, based on Allen and Coggan. Other versions use different cut-offs." Source line on the graphic.

## SEO / AEO / GEO package

- **H1:** Watts per kilogram (W/kg) in cycling explained. The answer is in the first 2 sentences (~45 words).
- **Schema:** Article, BreadcrumbList and FAQPage are generated by `seo.ts` from the `PageMeta` entry and `faq`. Nothing extra needed.
- **Entities:** watts per kilogram (W/kg), functional threshold power (FTP), system mass, drag area (CdA), Coggan power profile, Hunter Allen & Andrew Coggan, Garmin, REDs, International Olympic Committee.
- **Links out:** /guides/ftp-and-power-zones/, /guides/endurance-threshold-vo2/, /tools/climb-calculator/, /tools/power-zones/, /tools/workout-builder/.
- **Links in (add on implement):** FtpAndZones.tsx "Watts per kilogram" section → "the full W/kg guide"; ClimbCalculator.tsx "Why W/kg decides most climbs" → same; PowerZones.tsx NextSteps; BerkeleyOmnium.tsx training section (W/kg mention); /guides/ hub list.
- **PageMeta:** `{path: '/guides/watts-per-kilogram/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Watts per kilogram', '/guides/watts-per-kilogram/')], published/updated: <publish date>, title, description, faq}`

## Open questions

- Confirm the REDs citation's volume/pages (marked VERIFY).
- The "indoor apps use W/kg for virtual speed" FAQ line is a general claim; keep it general or cut it if you'd rather not describe other apps.
