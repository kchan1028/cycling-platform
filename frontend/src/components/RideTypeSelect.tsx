import type {CyclingRideType} from '../api/trends';
import './rideTypeSelect.css';

export default function RideTypeSelect({value, onChange}: {
 value: CyclingRideType;
 onChange: (value: CyclingRideType) => void;
}) {
 return <label className="ride-type-select">Ride type
  <select value={value} onChange={event => onChange(event.target.value as CyclingRideType)}>
   <option value="all">All cycling</option>
   <option value="indoor">Indoor</option>
   <option value="outdoor">Outdoor</option>
  </select>
 </label>;
}
