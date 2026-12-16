/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The 2D drawing of a plan derived from a drawing: walls, windows, doors and
 * fixtures drawn from the plan's data.
 */

import React from 'react';
import {wallFootprint} from '../../data/footprints';
import {APARTMENT_DATA} from '../../data/floorplanData';
import {openingsInGaps} from '../../data/openings';
import {usePlanFixtureLook} from '../workspace/extensions';
import {Opening, Point2D} from '../../types/floorplan';

interface Layer {
  toSvgX: (metres: number) => number;
  toSvgY: (metres: number) => number;
}

const points = (list: Point2D[], {toSvgX, toSvgY}: Layer) =>
  list.map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`).join(' ');

const WALL_STYLE: Record<string, {fill: string; hatch: boolean}> = {
  concrete: {fill: '#000000', hatch: false},
  masonry: {fill: '#0b1120', hatch: true},
  partition: {fill: '#1e293b', hatch: false},
};

/** Walls as the drawing outlines them; a piece's other segments share its outline. */
export const DerivedWalls: React.FC<Layer> = (layer) => {
  const drawn = new Set<string>();
  return (
    <g id="layer-derived-walls">
      {APARTMENT_DATA.walls
        .filter((wall) => wall.type !== 'balcony_parapet')
        .map((wall) => {
          if (wall.piece && drawn.has(wall.piece)) return null;
          const shape = wall.outline ?? wallFootprint(wall.start, wall.end, wall.thickness);
          if (wall.piece && wall.outline) drawn.add(wall.piece);
          const style = WALL_STYLE[wall.material ?? ''] ?? WALL_STYLE.masonry;
          return (
            <g key={wall.id} data-wall={wall.id} data-material={wall.material ?? ''}>
              <title>{`${wall.material ?? 'wall'}, ${Math.round(wall.thickness * 100)} cm${wall.isLoadBearing ? ', load-bearing' : ''}`}</title>
              <polygon points={points(shape, layer)} fill={style.fill} stroke="#1e293b" strokeWidth="1.2" />
              {style.hatch && <polygon points={points(shape, layer)} fill="url(#wallPattern)" pointerEvents="none" />}
            </g>
          );
        })}
    </g>
  );
};

const unit = (a: Point2D, b: Point2D) => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return {x: (b.x - a.x) / length, y: (b.y - a.y) / length};
};

/** Windows and glazed doors: the glass in the wall line, and the wall's faces either side. */
export const DerivedWindows: React.FC<Layer> = (layer) => {
  const {toSvgX, toSvgY} = layer;
  const thickness = new Map(openingsInGaps().map((gap) => [gap.opening.id, gap.thickness]));
  return (
    <g id="layer-windows">
      {APARTMENT_DATA.openings
        .filter((opening) => opening.type === 'window')
        .map((win) => {
          const u = unit(win.start, win.end);
          const n = {x: -u.y, y: u.x};
          const half = (thickness.get(win.id) ?? 0.3) / 2;
          const face = (side: number) => ({
            x1: toSvgX(win.start.x + n.x * half * side),
            y1: toSvgY(win.start.y + n.y * half * side),
            x2: toSvgX(win.end.x + n.x * half * side),
            y2: toSvgY(win.end.y + n.y * half * side),
          });
          const glass = (offset: number) => ({
            x1: toSvgX(win.start.x + n.x * offset),
            y1: toSvgY(win.start.y + n.y * offset),
            x2: toSvgX(win.end.x + n.x * offset),
            y2: toSvgY(win.end.y + n.y * offset),
          });
          return (
            <g key={win.id} className="group" data-opening={win.id}>
              <title>{win.label}</title>
              <line {...face(1)} stroke="#475569" strokeWidth="1.2" />
              <line {...face(-1)} stroke="#64748b" strokeWidth="1.2" />
              <line {...glass(0)} stroke="#38bdf8" strokeWidth="6" strokeLinecap="square" strokeOpacity="0.85" />
              <line {...glass(0.025)} stroke="#0284c7" strokeWidth="1.6" />
              <line {...glass(-0.025)} stroke="#0284c7" strokeWidth="1.6" />
              <text
                x={(toSvgX(win.start.x) + toSvgX(win.end.x)) / 2}
                y={(toSvgY(win.start.y) + toSvgY(win.end.y)) / 2 - 10}
                fill="#0284c7"
                fontSize="11"
                fontWeight="700"
                fontFamily="monospace"
                textAnchor="middle"
                className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
              >
                {win.width.toFixed(2)}m
              </text>
            </g>
          );
        })}
    </g>
  );
};

/** The swing of a door: from where it shuts round to where the drawing shows it open. */
function swingPath(door: Opening, {toSvgX, toSvgY}: Layer): {arc: string; tip: Point2D} {
  const hinge = door.hinge ?? door.start;
  const shut = Math.hypot(door.end.x - hinge.x, door.end.y - hinge.y) > 0.05 ? door.end : door.start;
  const radius = Math.hypot(shut.x - hinge.x, shut.y - hinge.y);
  const u = unit(hinge, shut);
  const tip = door.leafTip ?? {x: hinge.x - u.y * radius, y: hinge.y + u.x * radius};
  // Which way round: the sign of the turn from the shut leaf to the open one.
  const cross = (shut.x - hinge.x) * (tip.y - hinge.y) - (shut.y - hinge.y) * (tip.x - hinge.x);
  const r = radius * (toSvgX(1) - toSvgX(0));
  const arc =
    `M ${toSvgX(hinge.x)} ${toSvgY(hinge.y)} L ${toSvgX(shut.x)} ${toSvgY(shut.y)} ` +
    `A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${toSvgX(tip.x)} ${toSvgY(tip.y)} Z`;
  return {arc, tip};
}

export const DerivedDoors: React.FC<Layer> = (layer) => {
  const {toSvgX, toSvgY} = layer;
  return (
    <g id="layer-doors">
      {APARTMENT_DATA.openings
        .filter((opening) => opening.type === 'door')
        .map((door) => {
          const hinge = door.hinge ?? door.start;
          const {arc, tip} = swingPath(door, layer);
          return (
            <g key={door.id} className="group" data-opening={door.id}>
              <title>{`${door.label} (${door.width.toFixed(2)}m)`}</title>
              <line
                x1={toSvgX(door.start.x)}
                y1={toSvgY(door.start.y)}
                x2={toSvgX(door.end.x)}
                y2={toSvgY(door.end.y)}
                stroke="#c084fc"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path d={arc} fill="#c084fc" fillOpacity="0.1" stroke="#a855f7" strokeWidth="1.2" strokeDasharray="3,3" />
              <line x1={toSvgX(hinge.x)} y1={toSvgY(hinge.y)} x2={toSvgX(tip.x)} y2={toSvgY(tip.y)} stroke="#a855f7" strokeWidth="2.2" />
            </g>
          );
        })}
    </g>
  );
};

/**
 * Kitchen and bathroom fixtures, as outlined footprints. Those an app part
 * stands for (blok-core/ui/workspace/extensions) take its look: a fill, what
 * each small one is, and with `press` its action on a click.
 */
export const DerivedFixtures: React.FC<Layer & {kitchen: boolean; bathroom: boolean; press?: (run: () => void) => void}> = ({kitchen, bathroom, press, ...layer}) => {
  const {toSvgX, toSvgY} = layer;
  const scale = toSvgX(1) - toSvgX(0);
  const lookOf = usePlanFixtureLook();
  return (
    <g id="layer-derived-fixtures">
      {APARTMENT_DATA.appliances
        .filter((fixture) => (fixture.room === 'kitchen' ? kitchen : bathroom))
        .map((fixture) => {
          const colour = fixture.room === 'kitchen' ? '#22c55e' : '#f97316';
          const cx = toSvgX(fixture.x + fixture.width / 2);
          const cy = toSvgY(fixture.y + fixture.height / 2);
          const x = toSvgX(fixture.x);
          const y = toSvgY(fixture.y);
          const width = fixture.width * scale;
          const height = fixture.height * scale;
          const least = Math.min(width, height);
          // An app part's: what it is, and how it fills it.
          const look = lookOf(fixture);
          const kind = look?.kind;
          const fill = look?.fill ?? colour;
          const mark = look?.mark ?? colour;
          const open = look?.open && press ? look.open : null;
          return (
            <g
              key={fixture.id}
              transform={`rotate(${fixture.rotation ?? 0} ${cx} ${cy})`}
              data-fixture={fixture.type}
              {...look?.attributes}
              {...(open
                ? {
                    className: 'cursor-pointer',
                    onClick: (event: React.MouseEvent) => {
                      event.stopPropagation();
                      press?.(open.run);
                    },
                  }
                : {})}
            >
              <title>{open ? open.title : fixture.name}</title>
              <rect
                x={x}
                y={y}
                width={width}
                height={height}
                rx={fixture.type === 'bathtub' || fixture.type === 'toilet' ? 0.08 * scale : 0}
                fill={fill}
                fillOpacity={look?.fill ? 0.92 : 0.08}
                stroke={colour}
                strokeWidth="1.4"
              />
              {fixture.type === 'washing_machine' && (
                // Its drum, which is what tells it from a cabinet.
                <circle cx={cx} cy={cy} r={Math.min(fixture.width, fixture.height) * 0.32 * scale} fill="none" stroke={colour} strokeWidth="1.2" />
              )}
              {kind === 'hob' &&
                [-1, 1].flatMap((i) =>
                  [-1, 1].map((j) => <circle key={`${i}${j}`} cx={cx + (i * width) / 4} cy={cy + (j * height) / 4} r={least * 0.14} fill="none" stroke={mark} strokeWidth="1.1" pointerEvents="none" />),
                )}
              {kind === 'sink' && (
                <g pointerEvents="none" fill="none" stroke={mark} strokeWidth="1.1">
                  <rect x={x + width * 0.14} y={y + height * 0.14} width={width * 0.72} height={height * 0.72} rx={least * 0.14} />
                  <circle cx={cx} cy={cy} r={least * 0.05} fill={mark} />
                </g>
              )}
              {kind === 'fridge' && (
                // A tall unit, crossed as a drawing crosses what runs to the ceiling.
                <g pointerEvents="none" stroke={mark} strokeWidth="1.1" strokeOpacity="0.8">
                  <line x1={x} y1={y} x2={x + width} y2={y + height} />
                  <line x1={x + width} y1={y} x2={x} y2={y + height} />
                </g>
              )}
            </g>
          );
        })}
    </g>
  );
};
