import {apiFetch, API_BASE} from './index';
import type {CyclingRideType} from './trends';
import type {Performance} from '../types/types';

export function getPerformance(rideType: CyclingRideType = 'all', signal?: AbortSignal): Promise<Performance> {
 const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
 return apiFetch(API_BASE + '/performance/' + query, {signal}).then(r => r.json());
}
