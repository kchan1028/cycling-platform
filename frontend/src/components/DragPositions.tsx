import React from 'react';
import type {DragComparison, DragPosition} from '../api/dragTest';
import {cdaText, comparisonText} from '../utils/dragTest';

// Each position's average drag area and range, and what can be said about their differences. `heading` is the finding
// already shown above them, so it isn't repeated when it's all there is to say.
export default function DragPositions({positions, comparisons, minPairs, heading}: {
 positions: DragPosition[]; comparisons: DragComparison[]; minPairs?: number; heading?: string;
}) {
 const lines = comparisons.map(item => comparisonText(item, minPairs));
 return <>
  <div className="drag-table"><table>
   <caption>Lowest drag first</caption>
   <thead><tr><th scope="col">Position</th><th scope="col">CdA (m²)</th><th scope="col">Range</th><th scope="col">Pairs</th></tr></thead>
   <tbody>{positions.map(position => <tr key={position.name}>
    <th scope="row">{position.name}</th><td>{cdaText(position.cda)}</td>
    <td>{position.pairs > 1 ? `${cdaText(position.low)}–${cdaText(position.high)}` : '—'}</td><td>{position.pairs}</td>
   </tr>)}</tbody>
  </table></div>
  {lines.some(line => line !== heading) && <ul className="drag-comparisons">
   {lines.map(line => <li key={line}>{line}</li>)}
  </ul>}
 </>;
}
