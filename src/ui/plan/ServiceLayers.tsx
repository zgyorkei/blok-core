/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The trades' sheets over the plan: the electrical sheet's sockets, switches
 * and light points, the mechanical sheet's pipes, drains and ducts, each as
 * its sheet draws it.
 *
 * The sheets are drawn for white paper. On the plan's dark ground their black
 * and dark greys take the layer's own colour, and every other colour is
 * lightened, so a hot-water pipe stays red and a cold one blue. A white or
 * pale grey fill was paper, or shading on it, so it is left out.
 */

import React from 'react';
import {APARTMENT_DATA} from '../../data/floorplanData';
import {ServiceKind, ServicePath} from '../../types/floorplan';

export const SERVICE_ACCENT: Record<ServiceKind, string> = {electrical: '#facc15', mechanical: '#5eead4'};

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function onDark(hex: string, accent: string, fill = false): string | null {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Paper, or a pale shading on it, which would glare on the dark ground.
  if (min > (fill ? 0.8 : 0.94) && max - min < 0.1) return null;
  if (max === 0 || (max - min) / max < 0.2) return max < 0.6 ? accent : hex;
  const lighten = (v: number) => Math.round((v + (1 - v) * 0.35) * 255).toString(16).padStart(2, '0');
  return `#${lighten(r)}${lighten(g)}${lighten(b)}`;
}

interface Props {
  kind: ServiceKind;
  toSvgX: (m: number) => number;
  toSvgY: (m: number) => number;
}

export const ServiceLayer: React.FC<Props> = ({kind, toSvgX, toSvgY}) => {
  const layer = APARTMENT_DATA.services?.[kind];
  if (!layer) return null;
  const accent = SERVICE_ACCENT[kind];
  const scale = toSvgX(1) - toSvgX(0);
  const d = (path: ServicePath) =>
    path.lines
      .map((line) => line.map(([x, y], i) => `${i ? 'L' : 'M'}${toSvgX(x).toFixed(1)} ${toSvgY(y).toFixed(1)}`).join(''))
      .join('');
  return (
    <g id={`layer-${kind}`} className="pointer-events-none">
      <title>{layer.sheet}</title>
      {layer.paths.map((path, i) => {
        const fill = path.fill ? onDark(path.fill, accent, true) : null;
        const stroke = path.stroke ? onDark(path.stroke, accent) : null;
        if (!fill && !stroke) return null;
        return (
          <path
            key={i}
            d={d(path)}
            fill={fill ?? 'none'}
            stroke={stroke ?? 'none'}
            strokeWidth={Math.max((path.width ?? 0) * scale, 0.6)}
            strokeDasharray={path.dashed ? '3,2' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
      {layer.labels.map((label, i) => {
        const x = toSvgX(label.x);
        const y = toSvgY(label.y);
        return (
          <text
            key={i}
            x={x}
            y={y}
            transform={label.angle ? `rotate(${label.angle} ${x} ${y})` : undefined}
            fill={onDark(label.colour, accent) ?? accent}
            fontSize={Math.max(label.size * scale, 6)}
            fontFamily="Arial, Helvetica, sans-serif"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {label.text}
          </text>
        );
      })}
    </g>
  );
};
