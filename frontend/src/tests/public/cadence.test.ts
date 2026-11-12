import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {cadenceSession, forceTable, pedalForce, torque} from '../../public/cadence';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/cycling-cadence/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the cadence guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('torque and force follow power = torque × angular velocity', () => {
 assert.equal(torque(250, 90).toFixed(1), '26.5');
 assert.equal(torque(250, 60).toFixed(1), '39.8');
 assert.equal(Math.round(pedalForce(250, 90)), 154);
 assert.ok(Math.abs(pedalForce(250, 60) / pedalForce(250, 90) - 1.5) < 1e-9, '60 rpm should need 1.5× the force of 90 rpm');
 const rows = forceTable();
 for (let i = 1; i < rows.length; i++) assert.ok(rows[i].force < rows[i - 1].force, 'force should fall as cadence rises');
});

test('the cadence session pairs every cadence range with a power target', () => {
 for (const item of cadenceSession().steps) {
  for (const s of item.kind === 'repeat' ? item.steps : [item]) {
   if (s.cadence) assert.equal(s.target.type, 'power_ftp', `${s.label} has cadence but no power target`);
  }
 }
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Cadence is how many times your pedals go round each minute (rpm).'));
 assert.ok(page.includes('doi.org/10.1080/17461390802684325'), 'cites no research source');
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or filler, and a joint caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/you will (gain|get faster)|guaranteed|unlock|next level|seamless|crush your goals|the perfect cadence/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/doctor or physiotherapist/.test(page), 'missing caution');
});

test('the guide is listed on /guides/ and linked from the cycling hub', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/cycling/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the cadence guide`);
 }
});
