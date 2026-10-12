import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CLIMB_DEFAULTS, ClimbInput, formatClock, fromPower, fromTime, parseClock, powerAt, speedAt} from '../../public/climb';
import {PAGES, pageMeta} from '../../public/site';
import {renderer} from '../renderRoutes';

const ALPE: ClimbInput = {...CLIMB_DEFAULTS, distanceKm: 13.8, gradientPct: 8.1, riderKg: 72, bikeKg: 9};

test('speed and power invert each other', () => {
 for (const watts of [120, 250, 400]) assert.ok(Math.abs(powerAt(ALPE, speedAt(ALPE, watts)).watts - watts) < 1e-6, String(watts));
 const byTime = fromTime(ALPE, 3600);
 assert.ok(Math.abs(fromPower(ALPE, byTime.watts).seconds - 3600) < 1e-3);
});

test('climb estimates respond to power, weight and gradient in the right direction', () => {
 const base = fromPower(ALPE, 250).seconds;
 assert.ok(fromPower(ALPE, 260).seconds < base, 'more power is faster');
 assert.ok(fromPower({...ALPE, riderKg: 71}, 250).seconds < base, 'lighter is faster');
 assert.ok(fromPower({...ALPE, gradientPct: 9}, 250).seconds > base, 'steeper is slower');
 assert.ok(fromPower({...ALPE, cda: 0.3}, 250).seconds < base, 'less drag is faster');
});

test('estimates are physically plausible', () => {
 // ~3.5 W/kg up Alpe d'Huez: a bit over an hour; ~6.2 W/kg (a light pro): about 40 minutes.
 const amateur = fromPower(ALPE, 250);
 assert.ok(amateur.seconds > 60 * 60 && amateur.seconds < 72 * 60, formatClock(amateur.seconds));
 const pro = fromPower({...ALPE, riderKg: 60, bikeKg: 7, cda: 0.35}, 372);
 assert.ok(pro.seconds > 37 * 60 && pro.seconds < 44 * 60, formatClock(pro.seconds));
 // Gravity dominates on a climb; air resistance dominates on the flat.
 assert.ok(amateur.share.gravity > 0.85);
 const flat = fromPower({...ALPE, gradientPct: 0}, 250);
 assert.equal(flat.share.gravity, 0);
 assert.ok(flat.share.aero > 0.75);
 assert.ok(Math.abs(amateur.share.gravity + amateur.share.rolling + amateur.share.aero - 1) < 1e-9);
 // VAM = metres climbed per hour.
 assert.ok(Math.abs(amateur.vam - amateur.gainM / (amateur.seconds / 3600)) < 1e-6);
});

test('clock formatting and parsing', () => {
 assert.equal(formatClock(4017), '1:06:57');
 assert.equal(formatClock(754), '12:34');
 assert.equal(parseClock('1:05:30'), 3930);
 assert.equal(parseClock('65:30'), 3930);
 assert.equal(parseClock('65'), 3900);
 for (const bad of ['', 'abc', '1:2:3:4', '0']) assert.equal(parseClock(bad), null, bad);
});

test('the climb calculator page is indexable, pre-renders a worked example and is linked from the site', async () => {
 const meta = pageMeta('/tools/climb-calculator/');
 assert.equal(meta.kind, 'tool');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.startsWith('Free '));
 assert.ok(meta.description.length <= 160);

 const render = await renderer();
 const page = render('/tools/climb-calculator/');
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(page.includes(formatClock(fromPower(ALPE, 250).seconds)), 'default example result missing from the pre-rendered page');
 for (const text of ['Where your power goes', 'Why W/kg decides most climbs', 'Pacing a climb', 'What the estimate leaves out', 'Journal of Applied Biomechanics']) {
  assert.ok(page.includes(text), `missing ${text}`);
 }

 for (const path of ['/', '/tools/', '/accounts/', '/cycling/', '/guides/ftp-and-power-zones/', '/tools/power-zones/']) {
  // Outside the footer, which links it from every page.
  assert.ok(render(path).split('<footer')[0].includes('href="/tools/climb-calculator/"'), `${path} doesn't link to the climb calculator`);
 }
 assert.ok(PAGES.some(p => p.path === '/tools/climb-calculator/'));
});
