/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the drawing's CAD layers hold that the plan has no other place for
 * (FloorPlanModel.layerFeatures), over the plan as a CAD plan draws them: a
 * beam overhead dashed, a column solid, a drain as a drain's mark, a railing,
 * a suspended ceiling's edge, a stair, a fire barrier, each in its own colour,
 * its layer named on a hover.
 */

import React from 'react';
import {APARTMENT_DATA} from '../../data/floorplanData';
import {LayerFeature, LayerFeatureRole} from '../../types/floorplan';

export const STRUCTURE_LOOK: Record<LayerFeatureRole, {label: string; colour: string; dash?: string; fill?: boolean; width: number}> = {
  column: {label: 'Column', colour: '#e2e8f0', fill: true, width: 1.2},
  beam: {label: 'Beam, overhead', colour: '#fda4af', dash: '7 4', width: 1.4},
  railing: {label: 'Railing', colour: '#a5b4fc', width: 1.2},
  ceiling: {label: 'Suspended ceiling', colour: '#c4b5fd', dash: '2 3', width: 0.9},
  drainage: {label: 'Drain', colour: '#67e8f9', width: 1.2},
  sanitary: {label: 'Fitting', colour: '#94a3b8', width: 0.8},
  equipment: {label: 'Fitting', colour: '#94a3b8', width: 0.8},
  stair: {label: 'Stair', colour: '#fcd34d', width: 0.9},
  firestop: {label: 'Fire barrier', colour: '#f87171', dash: '5 2 1 2', width: 1.4},
};

interface Props {
  toSvgX: (m: number) => number;
  toSvgY: (m: number) => number;
  /** Pixels to a metre, for a drain's mark to keep its size. */
  scale: number;
}

function Feature({f, toSvgX, toSvgY, scale}: {f: LayerFeature} & Props) {
  const look = STRUCTURE_LOOK[f.role];
  const title = `${look.label}: ${f.layer}`;
  if (f.kind === 'point') {
    // A drain: a ring and its grating's cross, 15 cm across.
    const x = toSvgX(f.points[0].x);
    const y = toSvgY(f.points[0].y);
    const r = Math.max(3, 0.075 * scale);
    return (
      <g stroke={look.colour} strokeWidth={look.width} fill="none" data-feature-role={f.role}>
        <title>{title}</title>
        <circle cx={x} cy={y} r={r} />
        <line x1={x - r * 0.7} y1={y - r * 0.7} x2={x + r * 0.7} y2={y + r * 0.7} />
        <line x1={x - r * 0.7} y1={y + r * 0.7} x2={x + r * 0.7} y2={y - r * 0.7} />
      </g>
    );
  }
  const points = f.points.map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`).join(' ');
  const shared = {stroke: look.colour, strokeWidth: look.width, strokeDasharray: look.dash, 'data-feature-role': f.role};
  return f.kind === 'outline' ? (
    <polygon points={points} fill={look.fill ? look.colour : 'none'} fillOpacity={look.fill ? 0.55 : undefined} {...shared}>
      <title>{title}</title>
    </polygon>
  ) : (
    <polyline points={points} fill="none" {...shared}>
      <title>{title}</title>
    </polyline>
  );
}

export function StructureLayer(props: Props) {
  const features = APARTMENT_DATA.layerFeatures ?? [];
  if (!features.length) return null;
  return (
    <g data-testid="structure-layer">
      {features.map((f, i) => (
        <Feature key={i} f={f} {...props} />
      ))}
    </g>
  );
}
