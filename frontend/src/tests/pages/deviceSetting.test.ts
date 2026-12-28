import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deviceEnabled} from '../../features';
import {deviceBadges, withOffered} from '../../components/providers';
import type {WorkoutDeviceInfo} from '../../types/types';

test('a deployed build leaves Garmin and Wahoo off unless each is asked for; local development has them on', () => {
 assert.equal(deviceEnabled(undefined, false), false);
 assert.equal(deviceEnabled('', false), false);
 assert.equal(deviceEnabled('True', false), false);   // only 'true' counts
 assert.equal(deviceEnabled('true', false), true);
 assert.equal(deviceEnabled(undefined, true), true);
 assert.equal(deviceEnabled('false', true), false);
});

const platform = (key: string, kind: string) => ({key, kind, label: `Send to ${key}`, help: '', ready: true, issues: []});
const info = {status: 'ready', platforms: [platform('fit', 'download'), platform('garmin', 'sync'), platform('wahoo', 'sync')],
 unavailable: [], issues: [], trainer_files: [], workout: null, ftp: null} as unknown as WorkoutDeviceInfo;

test('a service this build does not offer moves to "not available yet", and downloads stay', () => {
 const shown = withOffered(info, {garmin: false, wahoo: true});
 assert.deepEqual(shown.platforms.map(p => p.key), ['fit', 'wahoo']);
 assert.deepEqual(shown.unavailable.map(p => p.label), ['Send to garmin']);
 assert.equal(withOffered(info, {garmin: true, wahoo: true}), info);
});

test('the calendar shows no badge for a service this build does not offer', () => {
 const status = {garmin: 'sent', wahoo: 'out_of_date'} as const;
 assert.deepEqual(deviceBadges(status, {garmin: true, wahoo: false}).map(badge => badge.text), ['On Garmin']);
 assert.deepEqual(deviceBadges(status, {garmin: true, wahoo: true}).map(badge => badge.text), ['On Garmin', 'Wahoo: send again']);
});
