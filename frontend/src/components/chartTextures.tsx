import React from 'react';

// Textures that set chart segments apart without relying on colour alone. Each segment gets a texture as well
// as its colour; the legend swatch draws the same texture with CSS so it matches the bars.
export type Texture = 'solid' | 'lines' | 'cross' | 'dots' | 'flat' | 'upright';
export interface Textured {key: string; color: string; texture: Texture}

const INK = '#0d131c';

/** SVG patterns for every textured series, ids `${prefix}-${key}`. */
export function TexturePatterns({prefix, series}: {prefix: string; series: Textured[]}) {
 return <defs>{series.filter(item => item.texture !== 'solid').map(({key, color, texture}) => {
  // Lines and cross-hatching run diagonally; flat lines are horizontal and upright lines vertical.
  const rotate = texture === 'lines' || texture === 'cross' ? 'rotate(45)' : texture === 'flat' ? 'rotate(90)' : undefined;
  return <pattern key={key} id={`${prefix}-${key}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform={rotate}>
   <rect width={6} height={6} fill={color}/>
   {texture === 'dots' ? <circle cx={3} cy={3} r={1.3} fill={INK}/> : <line x1={0} y1={0} x2={0} y2={6} stroke={INK} strokeWidth={2}/>}
   {texture === 'cross' && <line x1={0} y1={3} x2={6} y2={3} stroke={INK} strokeWidth={2}/>}
  </pattern>;
 })}</defs>;
}

export const textureFill = (prefix: string, item: Textured) =>
 item.texture === 'solid' ? item.color : `url(#${prefix}-${item.key})`;

/** The legend swatch in the same texture as the bars. */
export function textureSwatch({color, texture}: Textured): React.CSSProperties {
 const stripes = (angle: number) => `repeating-linear-gradient(${angle}deg, ${color} 0 3px, ${INK} 3px 4.5px)`;
 if (texture === 'lines') return {background: stripes(45)};
 if (texture === 'cross') return {background: `${stripes(45)}, ${stripes(-45)}`, backgroundBlendMode: 'darken'};
 if (texture === 'flat') return {background: stripes(0)};
 if (texture === 'upright') return {background: stripes(90)};
 if (texture === 'dots') return {background: `radial-gradient(${INK} 1.2px, transparent 1.4px) 0 0 / 4px 4px, ${color}`};
 return {background: color};
}
