import {useEffect, useRef} from 'react';
import './analysisLineChart.css';

interface ChartLine {
 color: string;
 values: (number | null)[];
 dash?: number[];
}

export default function AnalysisLineChart({lines, length, startLabel, endLabel, unit, projectionFrom, raceIndex, selected}: {
 lines: ChartLine[];
 length: number;
 startLabel: string;
 endLabel: string;
 unit: string;
 projectionFrom?: number;
 raceIndex?: number;
 selected?: number;
}) {
 const canvas = useRef<HTMLCanvasElement>(null);

 useEffect(() => {
  const element = canvas.current;
  if (!element) return;

  const draw = () => {
   const width = element.clientWidth;
   const height = element.clientHeight;
   const scale = window.devicePixelRatio || 1;
   element.width = Math.round(width * scale);
   element.height = Math.round(height * scale);
   const ctx = element.getContext('2d');
   if (!ctx) return;
   ctx.scale(scale, scale);

   const values = lines.flatMap(line => line.values.filter(value => value !== null));
   const upper = Math.max(1, ...values);
   const lower = Math.min(0, ...values);
   const step = Math.max(1, Math.ceil((upper - lower) / 4));
   const top = Math.ceil(upper / step) * step;
   const bottom = Math.floor(lower / step) * step;
   const left = 38;
   const right = width - 12;
   const base = height - 25;
   const x = (index: number) => left + index / Math.max(1, length - 1) * (right - left);
   const y = (value: number) => 12 + (top - value) / (top - bottom) * (base - 12);

   ctx.font = '11px system-ui, sans-serif';
   ctx.fillStyle = '#bdc8d7';
   ctx.textAlign = 'right';
   for (let value = bottom; value <= top; value += step) {
    ctx.beginPath();
    ctx.strokeStyle = value === 0 ? '#536279' : '#293446';
    ctx.moveTo(left, y(value));
    ctx.lineTo(right, y(value));
    ctx.stroke();
    ctx.fillText(String(value), left - 6, y(value) + 4);
   }

   if (projectionFrom !== undefined) {
    ctx.fillStyle = 'rgba(142, 203, 255, .07)';
    ctx.fillRect(x(projectionFrom), 12, right - x(projectionFrom), base - 12);
   }

   if (raceIndex !== undefined) {
    ctx.beginPath();
    ctx.strokeStyle = '#ffb84d';
    ctx.setLineDash([2, 3]);
    ctx.moveTo(x(raceIndex), 12);
    ctx.lineTo(x(raceIndex), base);
    ctx.stroke();
   }

   if (selected !== undefined) {
    ctx.beginPath();
    ctx.strokeStyle = '#bbc7d6';
    ctx.setLineDash([]);
    ctx.moveTo(x(selected), 12);
    ctx.lineTo(x(selected), base);
    ctx.stroke();
   }

   for (const line of lines) {
    for (const projected of [false, true]) {
     if (projected && projectionFrom === undefined) continue;
     ctx.beginPath();
     ctx.strokeStyle = line.color;
     ctx.fillStyle = line.color;
     ctx.lineWidth = 2;
     ctx.setLineDash(projected ? [...(line.dash?.length ? line.dash : [10, 3]), 1, 3] : line.dash || []);
     let previous = false;
     line.values.forEach((value, index) => {
      const inSegment = projectionFrom === undefined || (projected ? index >= projectionFrom : index <= projectionFrom);
      if (!inSegment || value === null) {
       previous = false;
       return;
      }
      if (previous) ctx.lineTo(x(index), y(value));
      else ctx.moveTo(x(index), y(value));
      previous = true;
     });
     ctx.stroke();
     const dot = selected !== undefined ? selected : (length === 1 ? 0 : undefined);
     if (dot !== undefined && line.values[dot] != null) {
      ctx.beginPath();
      ctx.arc(x(dot), y(line.values[dot]), 3, 0, Math.PI * 2);
      ctx.fill();
     }
    }
   }

   ctx.fillStyle = '#bdc8d7';
   ctx.textAlign = 'left';
   ctx.fillText(startLabel, left, height - 6);
   ctx.textAlign = 'center';
   ctx.fillText(unit, (left + right) / 2, height - 6);
   ctx.textAlign = 'right';
   ctx.fillText(endLabel, right, height - 6);
  };

  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(element);
  return () => observer.disconnect();
 }, [lines, length, startLabel, endLabel, unit, projectionFrom, raceIndex, selected]);

 return <canvas ref={canvas} className="analysis-line-chart" aria-hidden="true"/>;
}
