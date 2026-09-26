import React from 'react';
import {Route} from 'react-router-dom';
import HomePage from './pages/HomePage';
import {AthletesPage, CoachesPage, CyclingHub, GuidesIndex, ToolsIndex, TrainingHub} from './pages/Hubs';
import {AboutPage, ContactPage, PrivacyPage, TermsPage} from './pages/Trust';
import AccountsPage from './pages/Accounts';
import PowerZones from './pages/tools/PowerZones';
import WorkoutBuilder from './pages/tools/WorkoutBuilder';
import ClimbCalculator from './pages/tools/ClimbCalculator';
import StructuredTraining from './pages/guides/StructuredTraining';
import FtpAndZones from './pages/guides/FtpAndZones';
import ReadWorkout from './pages/guides/ReadWorkout';
import FitWorkoutFiles from './pages/guides/FitWorkoutFiles';
import WorkoutTypes from './pages/guides/WorkoutTypes';
import Recovery from './pages/guides/Recovery';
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
 '/guides/': GuidesIndex,
 '/guides/structured-training/': StructuredTraining,
 '/guides/ftp-and-power-zones/': FtpAndZones,
 '/guides/read-a-structured-workout/': ReadWorkout,
 '/guides/fit-workout-files/': FitWorkoutFiles,
 '/guides/endurance-threshold-vo2/': WorkoutTypes,
 '/guides/recovery-in-training-plans/': Recovery,
 '/athletes/': AthletesPage,
 '/coaches/': CoachesPage,
 '/accounts/': AccountsPage,
 '/about/': AboutPage,
 '/contact/': ContactPage,
 '/privacy/': PrivacyPage,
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
