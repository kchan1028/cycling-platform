import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {BIKEREG_BERKELEY, BIKEREG_CALIFORNIA, RACES, daysBetween, raceDate} from '../../public/raceCalendar';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/norcal-race-calendar/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const race = (name: string) => RACES.find(r => r.name === name)!;

test('the calendar guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 2);
});

test('races are in date order, link over https and never to the regional association', () => {
 const starts = RACES.map(r => r.start);
 assert.deepEqual(starts, [...starts].sort());
 for (const r of RACES) {
  assert.match(r.url, /^https:\/\//, r.name);
  assert.doesNotMatch(r.url, /ncnca/i, r.name);
 }
});

test('the dates and gaps quoted in the guide match the data', () => {
 assert.equal(raceDate(race('Cal Aggie Criterium')), 'Sat, Jan 30');
 assert.equal(raceDate(race('Golden State Race Series')), 'Apr 30 to May 2');
 assert.equal(daysBetween(race('Copperopolis Road Race').start, race('Berkeley Hills Road Race').start), 21);
 assert.equal(daysBetween(race('Berkeley Streets Criterium').start, race('Golden State Race Series').start), 12);
 // A 12-week block ending with race week: race week's Monday is five days before Saturday's road race.
 assert.equal(daysBetween('2027-01-18', race('Berkeley Hills Road Race').start), 12 * 7 + 5);
 assert.equal(RACES.at(-1)!.name, 'Oakland Grand Prix');
});

test('the guide pre-renders the table, BikeReg links and FAQPage markup, with no NCNCA link', async () => {
 const render = await renderer();
 const html = await render(PATH);
 assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
 const body = text(html);
 assert.ok(body.includes('runs from late January to mid-September'));
 for (const r of RACES) assert.ok(html.includes(escapeHtml(r.name)), `${r.name} missing`);
 assert.ok(html.includes(`href="${escapeHtml(BIKEREG_CALIFORNIA)}"`));
 assert.ok(html.includes(`href="${BIKEREG_BERKELEY}"`));
 assert.doesNotMatch(html, /href="[^"]*ncnca/i);
 const faq = jsonLd(pageMeta(PATH)).find((node: {'@type'?: string}) => node['@type'] === 'FAQPage');
 assert.ok(faq, 'FAQPage markup missing');
});

test('the guide is linked from the guides hub and the Berkeley Omnium guide', async () => {
 const render = await renderer();
 for (const from of ['/guides/', '/guides/berkeley-omnium/']) {
  assert.ok((await render(from)).includes(`href="${PATH}"`), `${from} doesn't link the calendar`);
 }
});

test('the FAQ season dates match the first and last races', () => {
 const answers = pageMeta(PATH).faq!.map(item => item.a).join(' ');
 const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {month: 'long', day: 'numeric', timeZone: 'UTC'});
 assert.ok(answers.includes(`${RACES[0].name} in Sacramento on ${longDate(RACES[0].start)}`));
 assert.ok(answers.includes(`${RACES.at(-1)!.name} on ${longDate(RACES.at(-1)!.start)}`));
});
