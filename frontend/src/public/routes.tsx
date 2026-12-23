import React from 'react';
import {Route} from 'react-router-dom';
import HomePage from './pages/HomePage';
import {AthletesPage, CoachesPage, CyclingHub, GuidesIndex, ToolsIndex, TrainingHub} from './pages/Hubs';
import {AboutPage, AccessibilityPage, ContactPage, HealthDataPage, PrivacyPage, TermsPage} from './pages/Trust';
import AccountsPage from './pages/Accounts';
import PowerZones from './pages/tools/PowerZones';
import WorkoutBuilder from './pages/tools/WorkoutBuilder';
import ClimbCalculator from './pages/tools/ClimbCalculator';
import TrainingLoadPlanner from './pages/tools/TrainingLoadPlanner';
import GearCalculator from './pages/tools/GearCalculator';
import HeartRateZoneCalculator from './pages/tools/HeartRateZoneCalculator';
import StructuredTraining from './pages/guides/StructuredTraining';
import FtpAndZones from './pages/guides/FtpAndZones';
import ReadWorkout from './pages/guides/ReadWorkout';
import FitWorkoutFiles from './pages/guides/FitWorkoutFiles';
import WorkoutTypes from './pages/guides/WorkoutTypes';
import Recovery from './pages/guides/Recovery';
import BerkeleyOmnium from './pages/guides/BerkeleyOmnium';
import RoadRaceVsCriterium from './pages/guides/RoadRaceVsCriterium';
import NorcalRaceCalendar from './pages/guides/NorcalRaceCalendar';
import WattsPerKilogram from './pages/guides/WattsPerKilogram';
import HeartRateZones from './pages/guides/HeartRateZones';
import SweetSpot from './pages/guides/SweetSpot';
import FtpTest from './pages/guides/FtpTest';
import PolarizedVsPyramidal from './pages/guides/PolarizedVsPyramidal';
import SeasonPeriodization from './pages/guides/SeasonPeriodization';
import ErgVsSlope from './pages/guides/ErgVsSlope';
import GearingForClimbs from './pages/guides/GearingForClimbs';
import IndoorVsOutdoorPower from './pages/guides/IndoorVsOutdoorPower';
import NormalizedPower from './pages/guides/NormalizedPower';
import CriticalPower from './pages/guides/CriticalPower';
import WarmUp from './pages/guides/WarmUp';
import Durability from './pages/guides/Durability';
import AerobicDecoupling from './pages/guides/AerobicDecoupling';
import PowerCurve from './pages/guides/PowerCurve';
import EfficiencyFactor from './pages/guides/EfficiencyFactor';
import OverUnderIntervals from './pages/guides/OverUnderIntervals';
import CarbsPerHour from './pages/guides/CarbsPerHour';
import RpeCycling from './pages/guides/RpeCycling';
import TimeOffCycling from './pages/guides/TimeOffCycling';
import TrainingLoad from './pages/guides/TrainingLoad';
import Cadence from './pages/guides/Cadence';
import ClimbPacing from './pages/guides/ClimbPacing';
import ExportToGarmin from './pages/guides/garmin/ExportToGarmin';
import SendFromConnect from './pages/guides/garmin/SendFromConnect';
import StartOnEdge from './pages/guides/garmin/StartOnEdge';
import TrainingCalendar from './pages/guides/garmin/TrainingCalendar';
import WorkoutTargets from './pages/guides/garmin/WorkoutTargets';
import IntervalsOutdoors from './pages/guides/garmin/IntervalsOutdoors';
import Troubleshooting from './pages/guides/garmin/Troubleshooting';
import {PAGES} from './site';

// Path -> page. Every entry must have metadata in site.ts (checked below), so
// no public page can ship without a title, description and canonical.
export const PUBLIC_COMPONENTS: Record<string, React.ComponentType> = {
 '/': HomePage,
 '/training/': TrainingHub,
 '/cycling/': CyclingHub,
 '/tools/': ToolsIndex,
 '/tools/power-zones/': PowerZones,
 '/tools/workout-builder/': WorkoutBuilder,
 '/tools/climb-calculator/': ClimbCalculator,
 '/tools/training-load-planner/': TrainingLoadPlanner,
 '/tools/gear-calculator/': GearCalculator,
 '/tools/heart-rate-zones/': HeartRateZoneCalculator,
 '/guides/': GuidesIndex,
 '/guides/structured-training/': StructuredTraining,
 '/guides/ftp-and-power-zones/': FtpAndZones,
 '/guides/read-a-structured-workout/': ReadWorkout,
 '/guides/fit-workout-files/': FitWorkoutFiles,
 '/guides/export-workout-to-garmin/': ExportToGarmin,
 '/guides/send-workout-to-garmin-edge/': SendFromConnect,
 '/guides/start-workout-garmin-edge/': StartOnEdge,
 '/guides/garmin-training-calendar/': TrainingCalendar,
 '/guides/garmin-workout-targets/': WorkoutTargets,
 '/guides/structured-workouts-outdoors/': IntervalsOutdoors,
 '/guides/garmin-workout-troubleshooting/': Troubleshooting,
 '/guides/endurance-threshold-vo2/': WorkoutTypes,
 '/guides/recovery-in-training-plans/': Recovery,
 '/guides/watts-per-kilogram/': WattsPerKilogram,
 '/guides/heart-rate-zones/': HeartRateZones,
 '/guides/sweet-spot-training/': SweetSpot,
 '/guides/ftp-test/': FtpTest,
 '/guides/polarized-vs-pyramidal-training/': PolarizedVsPyramidal,
 '/guides/season-periodization/': SeasonPeriodization,
 '/guides/erg-vs-slope-mode/': ErgVsSlope,
 '/guides/gearing-for-climbs/': GearingForClimbs,
 '/guides/indoor-vs-outdoor-power/': IndoorVsOutdoorPower,
 '/guides/normalized-power/': NormalizedPower,
 '/guides/critical-power-w-prime/': CriticalPower,
 '/guides/cycling-warm-up/': WarmUp,
 '/guides/cycling-durability/': Durability,
 '/guides/aerobic-decoupling/': AerobicDecoupling,
 '/guides/power-curve/': PowerCurve,
 '/guides/efficiency-factor/': EfficiencyFactor,
 '/guides/over-under-intervals/': OverUnderIntervals,
 '/guides/carbs-per-hour-cycling/': CarbsPerHour,
 '/guides/rpe-cycling/': RpeCycling,
 '/guides/time-off-cycling/': TimeOffCycling,
 '/guides/training-load-fitness-fatigue/': TrainingLoad,
 '/guides/cycling-cadence/': Cadence,
 '/guides/pacing-a-climb/': ClimbPacing,
 '/guides/berkeley-omnium/': BerkeleyOmnium,
 '/guides/road-race-vs-criterium/': RoadRaceVsCriterium,
 '/guides/norcal-race-calendar/': NorcalRaceCalendar,
 '/athletes/': AthletesPage,
 '/coaches/': CoachesPage,
 '/accounts/': AccountsPage,
 '/about/': AboutPage,
 '/contact/': ContactPage,
 '/privacy/': PrivacyPage,
 '/health-data-privacy/': HealthDataPage,
 '/accessibility/': AccessibilityPage,
 '/terms/': TermsPage,
};

for (const page of PAGES) {
 if (!PUBLIC_COMPONENTS[page.path]) throw new Error(`Public page ${page.path} has metadata but no component`);
}
for (const path of Object.keys(PUBLIC_COMPONENTS)) {
 if (!PAGES.some(p => p.path === path)) throw new Error(`Public page ${path} has no metadata in site.ts`);
}

// Route elements for both the browser router and the pre-renderer.
export function publicRoutes() {
 return Object.entries(PUBLIC_COMPONENTS).map(([path, Component]) => (
  <Route key={path} path={path} element={<Component/>}/>
 ));
}
