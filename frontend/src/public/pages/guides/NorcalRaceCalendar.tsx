import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {BIKEREG_BERKELEY, BIKEREG_CALIFORNIA, OMNIUM_CALENDAR, OMNIUM_SEASON, RACES, SEASON, raceDate} from '../../raceCalendar';

const meta = pageMeta('/guides/norcal-race-calendar/');

const Out = ({href, children}: {href: string; children: React.ReactNode}) => <a href={href} rel="noopener">{children}</a>;

export default function NorcalRaceCalendar() {
 return (
  <Article
   meta={meta}
   lede={<>The Northern California road season runs from late January to mid-September. It opens with criteriums and road races in
    the Central Valley, reaches the classic spring road races and the <Link to="/guides/berkeley-omnium/">Berkeley Omnium</Link> in
    April, and finishes with downtown criteriums in San Francisco and Oakland. Below are the {SEASON} dates, each linked to its
    organizer, with BikeReg for registration and a way to plan your training around the races you pick.</>}
   outline={[
    {id: 'calendar', label: `${SEASON} race dates`},
    {id: 'register', label: 'Registering on BikeReg'},
    {id: 'plan', label: 'Planning a season around it'},
    {id: 'limits', label: 'What this list leaves out'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/training-load-planner/', label: 'Plan weekly load toward a race'},
    {to: '/tools/workout-builder/', label: 'Build crit and road race workouts'},
   ]}
   sources={[
    {label: 'Berkeley Omnium: Northern California bike racing calendar', href: OMNIUM_CALENDAR, note: 'the fuller calendar this list is drawn from'},
    {label: 'Berkeley Omnium: Race the NorCal calendar', href: OMNIUM_SEASON, note: 'the season stop by stop, with the clubs behind each race'},
    {label: 'BikeReg: California cycling events', href: BIKEREG_CALIFORNIA},
    {label: `BikeReg: ${SEASON} Berkeley Omnium registration`, href: BIKEREG_BERKELEY},
   ]}
   methodology={<p>
    Dates come from each race organizer, or from the regional racing calendar where the organizer hadn’t yet published one, as collected
    on the <Out href={OMNIUM_CALENDAR}>Berkeley Omnium’s calendar</Out>, and were last checked on November 22, 2026. Dates, courses and
    permits change, so confirm on the organizer’s page or the BikeReg listing before you plan around a race. Training notes are general,
    not a plan for any one rider; check with a doctor before starting hard training if you have a health condition.
   </p>}
  >
   <h2 id="calendar">The {SEASON} Northern California road race dates</h2>
   <p>
    Each race name links to the race or its organizer. The Berkeley Omnium weekend is marked; racing both days in the same category
    puts you in its overall standing.
   </p>
   <div className="table-scroll">
    <table>
     <caption>Northern California road races, {SEASON} season</caption>
     <thead>
      <tr><th scope="col">Date</th><th scope="col">Race, format and place</th></tr>
     </thead>
     <tbody>
      {RACES.map(race => (
       <tr key={race.name}>
        <td className="nowrap">{raceDate(race)}</td>
        <td><Out href={race.url}>{race.name}</Out>{race.omnium && <> <strong>(Berkeley Omnium)</strong></>}
         <br/>{race.format}, {race.place}
         <br/><span className="small">{race.organizer}</span></td>
       </tr>
      ))}
     </tbody>
    </table>
   </div>

   <h2 id="register">Most NorCal races take entries on BikeReg</h2>
   <p>
    Northern California road races usually open registration on BikeReg a few weeks to a few months before race day. To see what’s
    open, browse <Out href={BIKEREG_CALIFORNIA}>California events on BikeReg</Out> and look for the race by name. For the Berkeley
    Omnium, the <Out href={BIKEREG_BERKELEY}>{SEASON} Berkeley Omnium page on BikeReg</Out> takes entries for both days; BikeReg shows
    registration opening on March 1, {SEASON}. Sanctioned races also need a USA Cycling license; each listing says which licenses it accepts.
   </p>

   <h2 id="plan">Pick one or two target races and plan backwards from them</h2>
   <p>
    A season with twenty-odd races can’t all be peaks. Choose one or two races that matter most, give them a build of several weeks,
    and treat the rest as training or as tune-ups. <Link to="/guides/season-periodization/">Season periodization</Link> explains how
    base, build and taper fit together.
   </p>
   <p>
    The calendar suggests natural pairings. Copperopolis, on March 27, is three weeks before the Berkeley Hills Road Race: a hard road
    race close enough to test your form and far enough out to recover. If the Berkeley Omnium is your goal, a 12-week block that ends
    with race week starts on Monday, January 18, so the January and February races fall inside the build. The Golden State Race Series
    starts 12 days after Berkeley Streets, which leaves time for a recovery week before three more days of racing.
   </p>
   <p>
    The formats ask for different things. Early-season and summer criteriums reward repeated surges and a sprint; Patterson Pass,
    Copperopolis, Berkeley Hills and Pescadero reward sustained climbing. <Link to="/guides/road-race-vs-criterium/">Road race vs
    criterium</Link> covers how to train for each, and the <Link to="/tools/training-load-planner/" data-track="guide_to_tool">training
    load planner</Link> helps you set weekly load so you arrive fresh rather than tired.
   </p>

   <h2 id="limits">This list covers road racing only</h2>
   <ul>
    <li>Gravel, mountain bike, cyclocross and track events aren’t listed.</li>
    <li>It isn’t every road race in the region. Smaller club races and weeknight series are left out.</li>
    <li>Dates are for the {SEASON} season. A race can move, change organizer or lose its permit, so confirm before you book travel.</li>
   </ul>

   <section aria-labelledby="faq">
    <h2 id="faq">Questions</h2>
    {meta.faq!.map(item => (
     <React.Fragment key={item.q}>
      <h3>{item.q}</h3>
      <p>{item.a}</p>
     </React.Fragment>
    ))}
   </section>

   <NextSteps items={[
    {to: '/guides/berkeley-omnium/', label: 'Racing the Berkeley Omnium', why: 'The April road race and crit weekend, and how to train for both.'},
    {to: '/guides/season-periodization/', label: 'Season periodization', why: 'How to build toward the races you picked.'},
    {to: '/tools/training-load-planner/', label: 'Training load planner', why: 'Weekly load that peaks at the right time.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
