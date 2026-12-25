# Draft: How many carbs per hour should you eat on a bike ride?

Status: draft for review (`/surgeiq-evergreen-content --draft`). Not in the site yet.

## Brief

- **Target question:** How much carbohydrate should I eat per hour on a bike ride, and how do I manage it without stomach trouble?
- **Reader:** a self-coached rider or coach doing rides of one to several hours who has heard "60–90 g an hour" and wants to know where it comes from and whether it applies to them.
- **Slug and path:** `carbs-per-hour-cycling`, `/guides/carbs-per-hour-cycling/`
- **Title (54 characters):** How Many Carbs per Hour Should You Eat on a Bike Ride?
- **Meta description (144 characters):** Nothing under an hour, 30–60 g of carbohydrate an hour on 1–2.5 h rides, 60–90 g on longer or harder ones, and how to eat that much comfortably.
- **SurgeIQ link:** in SurgeIQ Lab accounts, planned rides of an hour or more show a carbohydrate target in grams an hour and in total, which also appears in the calendar feed. Riders log what they ate on rides of an hour or more. The ride page compares it with the target and with an estimate of carbohydrate burned, made only from measured power. A Fueling card looks for a pattern between carbohydrate an hour and late-ride fade on rides of 90 minutes or more, and says it isn't cause and effect. Accounts aren't open publicly, so the page says "part of SurgeIQ Lab accounts; that page says what's available".
- **Links out to SurgeIQ:** cycling durability, aerobic decoupling, normalized power, training load and fatigue, workout builder.
- **Links in (add on implement):** durability guide (fueling as one cause of late-ride fade), aerobic decoupling guide (what else moves decoupling), training load guide (long rides).
- **Sources:**
  - Thomas, Erdman & Burke 2016, ACSM / Academy of Nutrition and Dietetics / Dietitians of Canada joint position statement (doi 10.1249/MSS.0000000000000852): the during-exercise carbohydrate guidance by duration; refer to a dietitian for a personal plan.
  - Jeukendrup 2014, *Sports Medicine* (doi 10.1007/s40279-014-0148-z): mouth rinse or small amounts around 1 h; up to about 60 g/h from one carbohydrate source over 2–3 h; about 90 g/h for longer events only with multiple transportable carbohydrates; adjust down at low intensity; advice independent of body weight and training status.
  - Jeukendrup 2017, *Sports Medicine* (doi 10.1007/s40279-017-0690-6): the gut can be trained; high-carbohydrate intake increases intestinal transporters and likely reduces GI distress.
  - Ettema & Lorås 2009, *Eur J Appl Physiol* (doi 10.1007/s00421-009-1008-7): gross efficiency is the useful measure of cycling efficiency, and energy spent rises linearly with work rate. (The app's 23.5% figure is its own working assumption, stated in methodology.)
- **Visuals:** (1) a grid of the app's targets by duration and effort; (2) a "burned vs eaten" bar chart for a 3-hour ride: about 305 g burned, 180–270 g eaten at 60–90 g/h, the rest from stored glycogen.

### Minto pyramid

```
Situation:    Riders hear "60–90 g of carbohydrate an hour" and see gels and drink mixes sold on it.
Complication: The number depends on how long and how hard the ride is, the top of the range only works
              with the right sugars and a practised gut, and on hard rides you burn more than you can eat.
Question:     How many carbs per hour should I eat on a bike ride?
Answer:       Little or nothing for rides under about an hour, 30–60 g an hour for rides of 1 to 2.5 hours,
              and 60–90 g an hour for longer or harder rides, starting early and in small amounts. Above
              about 60 g an hour you need a glucose and fructose mix and a gut you have trained to take it.
Key line (order: how much → what limits it → why it still falls short → how to make it work):
  1. The amount scales with ride length and effort: none under an hour, 30–60 g/h to 2.5 h, 60–90 g/h beyond.
     └ Thomas 2016; Jeukendrup 2014; the app's targets; 1.5 h easy 45 g, 2 h hard 150 g, 4 h moderate 360 g
  2. Absorption sets the ceiling: about 60 g/h from one sugar, about 90 g/h only with glucose plus fructose.
     └ Jeukendrup 2014
  3. On a hard ride you burn more carbohydrate than you can absorb, so fuel slows the drain rather than refilling it.
     └ 3 h at 170 W average, 180 W NP, FTP 250: about 305 g burned (about 100 g/h)
  4. Start early, eat little and often, and practise the amounts in training, because the gut adapts.
     └ Jeukendrup 2017; grams to food; a bottle at 6% = 30 g per 500 ml
```

Vertical test: each point answers "why?" or "how?" for the one above. Horizontal test: amount, limit, shortfall, method; points 2 and 3 don't overlap (2 is intake, 3 is use).

## Page copy

# How many carbs per hour should you eat on a bike ride?

**Lede:** For rides under about an hour, you need little or no carbohydrate. For rides of one to two and a half hours, aim for 30 to 60 grams an hour, and for longer or harder rides, 60 to 90 grams an hour. Start in the first half hour and eat little and often. Above about 60 grams an hour you need a mix of glucose and fructose and a gut you've trained to take it.

## How much you need depends on how long and how hard you ride {#how-much}

The sports-nutrition consensus sets carbohydrate during exercise by duration (Thomas, Erdman and Burke, 2016; Jeukendrup, 2014):

| Ride | Carbohydrate |
|---|---|
| Under about 1 hour | None needed. On a hard hour, a small amount or a sports-drink mouth rinse may help. |
| 1 to 2.5 hours | 30–60 g an hour |
| Over 2.5 hours, or long and hard | 60–90 g an hour |

Effort matters as well as time. On an easy ride your muscles burn less carbohydrate, so the lower end of each range is enough. A hard group ride or a race pushes you toward the top.

SurgeIQ Lab turns this into a target for each planned ride, rounded to the nearest 5 g in total:

- 1.5 hours easy: 30 g an hour, 45 g in all
- 2 hours hard: 75 g an hour, 150 g in all
- 4 hours moderate: 90 g an hour, 360 g in all

> **Visual 1:** the target grid (60 min+, 120 min+, 180 min+ × easy, moderate, hard: 30/45/60, 60/60/75, 75/90/90 g/h). Caption: "Carbohydrate targets rise with the ride's length and how hard it is. Rides under an hour have none."

The guidance doesn't scale with body weight or fitness (Jeukendrup, 2014). A lighter rider and a heavier one take in about the same grams an hour, because the limit is how fast the gut can absorb sugar, not body size.

## Your gut sets the ceiling: about 60 g an hour from one sugar, 90 g with glucose and fructose {#ceiling}

Glucose, and the glucose chains in maltodextrin, cross the gut wall through one transporter, and that route tops out at about 60 g an hour. Eat more glucose than that and the extra sits in your gut instead of reaching your muscles, which is where bloating and cramps come from.

Fructose uses a different transporter. Mixing the two lets you absorb about 90 g an hour (Jeukendrup, 2014). Many drink mixes and gels list both on the label, often in a ratio of about 2 parts glucose or maltodextrin to 1 part fructose. Plain sugar (sucrose) is half glucose and half fructose, so ordinary food can get there too.

So 60 g an hour is easy to reach with almost anything. Above that, what you eat matters as much as how much.

## On a hard ride you burn more than you can eat, so fuel slows the drain {#burn}

Take a 3-hour ride at 170 W average power and 180 W normalized power, for a rider with an FTP of 250 W:

- Work done: 170 W × 10,800 s = 1,836 kJ.
- Energy spent: the body turns only about a quarter of its energy into work at the pedals, so about 1,870 kcal.
- At this effort (normalized power 72% of FTP), about two-thirds of that comes from carbohydrate: roughly 305 g, or about 102 g an hour.

Even at 90 g an hour, you would eat 270 g. At 60 g an hour, 180 g. The rest comes from the glycogen stored in your muscles and liver, which is why the last hour of a long ride feels different from the first. Fueling during the ride slows that drain and keeps more in reserve for the end. It doesn't replace everything you burn.

> **Visual 2:** horizontal bars for the 3-hour ride: burned about 305 g; eaten 180 g at 60 g/h and 270 g at 90 g/h; the gap labelled "from stored glycogen". Caption: "On a 3-hour tempo ride you burn about 305 g of carbohydrate. Eating 60–90 g an hour covers most of it; stored glycogen covers the rest."

This is also why the same ride can look different depending on what you ate. Late-ride fade, a falling power-to-heart-rate ratio (see [aerobic decoupling](/guides/aerobic-decoupling/)) and lower power after a lot of work (see [durability](/guides/cycling-durability/)) all have several causes, and under-fueling is one of them.

## Start early, eat little and often, and practise in training {#practice}

The gut adapts to what you give it. A high-carbohydrate diet increases the transporters that absorb sugar, and regular practice makes a full stomach easier to ride with and stomach trouble less likely (Jeukendrup, 2017). So the time to find out whether you can take 80 g an hour is on a long training ride, not on race day.

1. Start within the first 30 minutes, before you feel hungry.
2. Split the hour into two or three feeds, for example every 20 minutes.
3. Work out grams from the label. A 500 ml bottle mixed at 6% carbohydrate holds 30 g. Gels and bars vary; check each one.
4. Build up over several weeks: if 40 g an hour is comfortable, try 60, then 75, then 90 on your longest rides.
5. Drink with it. Very concentrated carbohydrate on its own can sit heavily.

A worked hour at 75 g: one 500 ml bottle at 6% (30 g), plus a gel (check the label; say 25 g), plus half a bar (say 20 g).

**In SurgeIQ Lab.** Planned rides of an hour or more show a carbohydrate target in grams an hour and in total, and the target also appears in the calendar feed. After the ride you can log what you ate; the ride page compares it with the planned target, when the ride completed a planned workout, and with an estimate of what you burned, made only from measured power. The Fueling card looks for a pattern between carbohydrate an hour and late-ride fade across your rides of 90 minutes or more, and says plainly that a pattern isn't cause and effect. That is part of SurgeIQ Lab accounts; that page says what's available.

**Health note.** This is general sports-nutrition guidance, not a personal plan. If you have diabetes, a digestive condition, or a history of disordered eating, or you get regular stomach trouble on rides, see a doctor or a registered sports dietitian before changing how you fuel.

## FAQ

**Do I need to eat on a one-hour ride?**
Usually not. Your stored glycogen covers an hour of riding. On a hard hour, such as a race or a hard interval session, a small amount of carbohydrate or a sports-drink mouth rinse may help, but a full feeding plan isn't needed.

**Should heavier riders eat more carbohydrate per hour?**
Not much. The limit on carbohydrate during a ride is how fast your gut can absorb it, which doesn't scale with body weight, so the per-hour guidance is the same for most riders. A heavier rider may burn more in total, which makes eating enough more important on long rides.

**Can I eat real food instead of gels?**
Yes. Rice cakes, bananas, sandwiches and sweets all supply carbohydrate. They are bulkier and slower to eat, so they suit easier riding and the early hours. Gels and drink mixes make higher amounts, above about 60 g an hour, easier to reach because they are easy to eat while riding hard and often combine glucose and fructose.

## How this guide was written (methodology)

The amounts come from the ACSM, Academy of Nutrition and Dietetics and Dietitians of Canada joint position statement (Thomas, Erdman and Burke, 2016) and Jeukendrup's 2014 review of carbohydrate during exercise, which sets out the 60 g and 90 g ceilings and the need for more than one kind of sugar above 60 g. Jeukendrup's 2017 review is the source for the gut-training section. For the worked burn, the guide uses SurgeIQ Lab's own estimate: work in kJ divided by a gross efficiency of 23.5% gives energy spent, and the carbohydrate share rises with normalized power against FTP, from about 45% at 50% of FTP to about 95% at FTP. That share curve is a working estimate built from typical fuel-use curves, not a measurement, and individual riders differ; Ettema and Lorås (2009) review how cycling efficiency is measured. The app's targets are shown as it sets them. Food amounts are examples; labels differ. Higher intakes, such as 120 g an hour, have been studied in elite athletes but aren't consensus advice, so the guide stops at 90 g. Nothing here is dated.

## Sources

- Thomas DT, Erdman KA, Burke LM. American College of Sports Medicine Joint Position Statement. Nutrition and Athletic Performance. Med Sci Sports Exerc. 2016;48(3):543-568. https://doi.org/10.1249/MSS.0000000000000852
- Jeukendrup A. A step towards personalized sports nutrition: carbohydrate intake during exercise. Sports Med. 2014;44(Suppl 1):S25-S33. https://doi.org/10.1007/s40279-014-0148-z
- Jeukendrup AE. Training the gut for athletes. Sports Med. 2017;47(Suppl 1):101-110. https://doi.org/10.1007/s40279-017-0690-6
- Ettema G, Lorås HW. Efficiency in cycling: a review. Eur J Appl Physiol. 2009;106(1):1-14. https://doi.org/10.1007/s00421-009-1008-7
