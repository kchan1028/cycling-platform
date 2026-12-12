import type {Athlete} from '../types/types';
import React from 'react';
import {displayWeight} from '../utils/weight';

export default function EstimatedCategory({profile, onEdit}: {profile: Athlete; onEdit?: () => void}) {
 const unit = profile.weight_unit ?? 'kg';
 return (
<section className="profile-panel estimated-category">
      <h2>Estimated performance category</h2>
      {profile.category_estimate?.category ? <>
       <strong className="profile-category">{profile.category_estimate.category === 'Novice' ? 'Novice' : 'Category ' + profile.category_estimate.category}</strong>
       <p>{profile.category_estimate.watts_per_kg} W/kg · {profile.ftp} W FTP / {profile.weight_kg == null ? '—' : `${displayWeight(profile.weight_kg, unit)} ${unit}`}</p>
      </> : <p>{profile.category_estimate?.reason || 'Save your gender, FTP, and weight to see an estimate.'}</p>}
      <p>Update your profile to refresh this FTP-only estimate. These are approximate app-defined bands, not an official racing category or a prediction of race results.</p>
      {profile.category_estimate?.bands?.length > 0 && <details><summary>Comparison bands ({profile.gender === 'woman' ? 'women' : 'men'})</summary>
       <table className="category-bands"><thead><tr><th>Category</th><th>FTP W/kg</th></tr></thead><tbody>
        {profile.category_estimate.bands.map((band, index, bands) => <tr key={band.category}><td>{band.category}</td><td>{band.min_watts_per_kg.toFixed(1)}{bands[index + 1] ? ' to <' + bands[index + 1].min_watts_per_kg.toFixed(1) : '+'}</td></tr>)}
       </tbody></table>
      </details>}
      <p><a href="https://www.trainingpeaks.com/blog/power-profiling/" target="_blank" rel="noreferrer">About power profiling</a> — race performance also depends on skills, tactics, and efforts beyond FTP. The linked article explains the method's limitations; the bands above are our simplified heuristic.</p>
      {onEdit && <button type="button" className="outline" onClick={onEdit}>Update profile</button>}
     </section>
 );
}
