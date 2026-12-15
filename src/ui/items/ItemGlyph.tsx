/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Stylised top-down plan symbols.
 *
 * Every glyph is drawn to the item's real footprint in SVG units and centred
 * on the origin, so a 2.28 m sofa is exactly as wide on the plan as a 2.28 m
 * wall. Local +y is the front of the piece, which is what rotation turns.
 *
 * The drawings are deliberately schematic rather than pictorial: on an
 * architectural plan a few strokes in the right places ("this has a back and
 * two arms") identify a sofa far faster than a literal outline would.
 */

import React from 'react';
import {ItemCategory} from '../../types/items';
import {getCategory, SymbolShape} from '../../data/itemCategories';
import {metresToUnits} from '../../data/planScale';

const INDUSTRIAL_SHAPES: ReadonlySet<SymbolShape> = new Set<SymbolShape>([
  'machine', 'bench', 'counter', 'rack', 'gondola', 'conveyor', 'vehicle', 'tank', 'cabinet', 'unit', 'round', 'pallet',
  'sink', 'range', 'rail', 'bin',
]);

interface GlyphProps {
  category: ItemCategory;
  /** Footprint in SVG units. */
  width: number;
  depth: number;
  stroke: string;
  fill: string;
  /** A dog house's door, left or right of its front as one faces it. */
  doorSide?: 'left' | 'right';
}

/**
 * Line weights scale with the symbol.
 *
 * A fixed weight makes small pieces look clumsy next to large ones: the same
 * 1.6-unit outline is about 6% of a subwoofer's width but 13% of a game
 * controller's, so the little things read as heavy blobs. Clamped at both ends
 * so a rug does not get hairlines and a controller stays visible.
 */
function strokeWeights(width: number, depth: number) {
  const unit = Math.min(width, depth);
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  return {
    BODY: clamp(unit * 0.055, 0.7, 1.8),
    DETAIL: clamp(unit * 0.045, 0.55, 1.4),
    HAIRLINE: clamp(unit * 0.033, 0.4, 1.0),
  };
}

/** Keeps a corner radius from swallowing a thin item like a TV. */
function radius(width: number, depth: number, fraction = 0.1) {
  return Math.max(0.5, Math.min(width, depth) * fraction);
}

/** How many repeats of a real-world module (a seat, a door) fit across a span. */
function clampCount(spanUnits: number, moduleMetres: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(spanUnits / metresToUnits(moduleMetres))));
}

export const ItemGlyph: React.FC<GlyphProps> = ({category, width: w, depth: d, stroke, fill, doorSide}) => {
  const definition = getCategory(category);
  if (definition.mode === 'industrial' && definition.symbol) {
    // Drawn as a domestic piece is, or as plant is on a layout drawing.
    if (!INDUSTRIAL_SHAPES.has(definition.symbol as SymbolShape)) {
      return <ItemGlyph category={definition.symbol as ItemCategory} width={w} depth={d} stroke={stroke} fill={fill} />;
    }
    return <IndustrialGlyph shape={definition.symbol as SymbolShape} tag={definition.tag} width={w} depth={d} stroke={stroke} fill={fill} />;
  }
  const halfW = w / 2;
  const halfD = d / 2;
  const {BODY, DETAIL, HAIRLINE} = strokeWeights(w, d);
  const line = {stroke, strokeWidth: DETAIL, fill: 'none', strokeLinecap: 'round' as const};

  // Shared body: the footprint rectangle every symbol sits inside.
  const body = (r = radius(w, d)) => (
    <rect x={-halfW} y={-halfD} width={w} height={d} rx={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
  );

  switch (category) {
    case 'sofa':
    case 'armchair': {
      const isSofa = category === 'sofa';
      const arm = w * (isSofa ? 0.13 : 0.18);
      const back = d * 0.28;
      const seats = isSofa ? clampCount(w - arm * 2, 0.65, 2, 4) : 1;
      const seatLeft = -halfW + arm;
      const seatRight = halfW - arm;

      return (
        <g>
          {body()}
          {/* Back rest along the rear edge */}
          <rect
            x={-halfW}
            y={-halfD}
            width={w}
            height={back}
            rx={radius(w, back, 0.25)}
            fill={stroke}
            fillOpacity={0.22}
            stroke={stroke}
            strokeWidth={DETAIL}
          />
          {/* Arm rests */}
          <rect x={-halfW} y={-halfD} width={arm} height={d} rx={radius(arm, d, 0.25)} {...line} />
          <rect x={halfW - arm} y={-halfD} width={arm} height={d} rx={radius(arm, d, 0.25)} {...line} />
          {/* Seat cushion divisions */}
          {Array.from({length: seats - 1}, (_, i) => {
            const x = seatLeft + ((seatRight - seatLeft) * (i + 1)) / seats;
            return <line key={i} x1={x} y1={-halfD + back} x2={x} y2={halfD} {...line} strokeWidth={HAIRLINE} />;
          })}
        </g>
      );
    }

    case 'bed': {
      const pillowD = d * 0.15;
      const pillowW = w * 0.42;
      const inset = w * 0.03;
      return (
        <g>
          {body()}
          {/* Head end: two pillows */}
          <rect
            x={-halfW + inset}
            y={-halfD + inset}
            width={pillowW}
            height={pillowD}
            rx={radius(pillowW, pillowD, 0.3)}
            {...line}
          />
          <rect
            x={halfW - inset - pillowW}
            y={-halfD + inset}
            width={pillowW}
            height={pillowD}
            rx={radius(pillowW, pillowD, 0.3)}
            {...line}
          />
          {/* Turned-down duvet */}
          <line x1={-halfW} y1={-halfD + d * 0.3} x2={halfW} y2={-halfD + d * 0.3} {...line} />
        </g>
      );
    }

    case 'diningTable':
    case 'coffeeTable': {
      const r = radius(w, d, category === 'coffeeTable' ? 0.22 : 0.06);
      const inset = Math.min(w, d) * 0.12;
      return (
        <g>
          {body(r)}
          <rect
            x={-halfW + inset}
            y={-halfD + inset}
            width={w - inset * 2}
            height={d - inset * 2}
            rx={Math.max(0.5, r - inset * 0.5)}
            {...line}
            strokeWidth={HAIRLINE}
            strokeDasharray="4,3"
          />
        </g>
      );
    }

    case 'desk': {
      const pedestal = w * 0.28;
      return (
        <g>
          {body(radius(w, d, 0.05))}
          {/* Drawer pedestal */}
          <rect x={halfW - pedestal} y={-halfD} width={pedestal} height={d} {...line} />
          <line x1={halfW - pedestal} y1={-halfD + d / 3} x2={halfW} y2={-halfD + d / 3} {...line} strokeWidth={HAIRLINE} />
          <line x1={halfW - pedestal} y1={-halfD + (d * 2) / 3} x2={halfW} y2={-halfD + (d * 2) / 3} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'chair': {
      const back = d * 0.2;
      return (
        <g>
          <rect
            x={-halfW}
            y={-halfD + back}
            width={w}
            height={d - back}
            rx={radius(w, d, 0.16)}
            fill={fill}
            stroke={stroke}
            strokeWidth={BODY}
          />
          <rect x={-halfW} y={-halfD} width={w} height={back} rx={radius(w, back, 0.3)} fill={stroke} fillOpacity={0.3} stroke={stroke} strokeWidth={DETAIL} />
        </g>
      );
    }

    case 'wardrobe': {
      const doors = clampCount(w, 0.75, 1, 4);
      return (
        <g>
          {body(radius(w, d, 0.04))}
          {Array.from({length: doors - 1}, (_, i) => {
            const x = -halfW + (w * (i + 1)) / doors;
            return <line key={i} x1={x} y1={-halfD} x2={x} y2={halfD} {...line} />;
          })}
          {/* Handles sit on the front face */}
          {Array.from({length: doors}, (_, i) => {
            const centre = -halfW + (w * (i + 0.5)) / doors;
            const offset = (w / doors) * 0.3;
            return (
              <circle
                key={i}
                cx={centre + (i % 2 === 0 ? offset : -offset)}
                cy={halfD - Math.min(d * 0.25, 4)}
                r={Math.max(0.8, Math.min(w, d) * 0.035)}
                fill={stroke}
              />
            );
          })}
        </g>
      );
    }

    case 'dresser':
    case 'nightstand': {
      const drawers = category === 'nightstand' ? 1 : clampCount(w, 0.7, 2, 4);
      return (
        <g>
          {body(radius(w, d, 0.06))}
          {/* Front rail, so the facing side is unambiguous */}
          <line x1={-halfW} y1={halfD - d * 0.28} x2={halfW} y2={halfD - d * 0.28} {...line} strokeWidth={HAIRLINE} />
          {Array.from({length: drawers}, (_, i) => {
            const centre = -halfW + (w * (i + 0.5)) / drawers;
            const half = (w / drawers) * 0.18;
            return (
              <line
                key={i}
                x1={centre - half}
                y1={halfD - d * 0.13}
                x2={centre + half}
                y2={halfD - d * 0.13}
                {...line}
                strokeWidth={BODY * 1.3}
              />
            );
          })}
        </g>
      );
    }

    case 'shelf': {
      const bays = clampCount(w, 0.5, 2, 6);
      return (
        <g>
          {body(radius(w, d, 0.04))}
          {Array.from({length: bays - 1}, (_, i) => {
            const x = -halfW + (w * (i + 1)) / bays;
            return <line key={i} x1={x} y1={-halfD} x2={x} y2={halfD} {...line} strokeWidth={HAIRLINE} />;
          })}
        </g>
      );
    }

    case 'rug': {
      const inset = Math.min(w, d) * 0.1;
      return (
        <g>
          <rect
            x={-halfW}
            y={-halfD}
            width={w}
            height={d}
            rx={radius(w, d, 0.04)}
            fill={fill}
            stroke={stroke}
            strokeWidth={BODY}
            strokeDasharray="7,4"
          />
          <rect
            x={-halfW + inset}
            y={-halfD + inset}
            width={w - inset * 2}
            height={d - inset * 2}
            {...line}
            strokeWidth={HAIRLINE}
            strokeDasharray="3,3"
          />
        </g>
      );
    }

    case 'tv': {
      const footW = w * 0.3;
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} rx={0.5} fill={stroke} fillOpacity={0.35} stroke={stroke} strokeWidth={BODY} />
          {/* Stand, projecting behind the screen */}
          <rect x={-footW / 2} y={-halfD - Math.max(2, d * 0.9)} width={footW} height={Math.max(2, d * 0.9)} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'hangingChair': {
      // From above: the stand's ring, the egg inside it open at the front (+y), its cushion, and the arm
      // of the C from the back to the hook over the middle.
      const r = (Math.min(w, d) / 2) * 0.96;
      const eggX = w * 0.44;
      const eggY = d * 0.33;
      return (
        <g>
          <circle cx={0} cy={0} r={r} {...line} strokeWidth={HAIRLINE} />
          <ellipse cx={0} cy={0} rx={eggX} ry={eggY} fill={fill} stroke={stroke} strokeWidth={BODY} />
          <path
            d={`M ${-eggX * 0.62} ${eggY * 0.78} Q 0 ${eggY * 0.35} ${eggX * 0.62} ${eggY * 0.78}`}
            {...line}
            strokeWidth={HAIRLINE}
          />
          <ellipse cx={0} cy={eggY * 0.08} rx={eggX * 0.62} ry={eggY * 0.55} {...line} strokeWidth={HAIRLINE} />
          <line x1={0} y1={-r} x2={0} y2={0} stroke={stroke} strokeWidth={BODY * 1.6} strokeLinecap="round" />
          <circle cx={0} cy={0} r={Math.max(0.6, r * 0.05)} fill={stroke} />
        </g>
      );
    }

    case 'birdFeeder': {
      // From above: the stand's three legs and the bars between their feet, and over them the roof, its ridge across.
      const reach = (Math.min(w, d) / 2) * 0.94;
      const feet = [0, 120, 240].map((degrees) => {
        const a = (degrees * Math.PI) / 180;
        return {x: Math.sin(a) * reach, y: Math.cos(a) * reach};
      });
      const roofW = w * 0.94;
      const roofD = d * 0.77;
      return (
        <g>
          <polygon points={feet.map((f) => `${f.x},${f.y}`).join(' ')} {...line} strokeWidth={HAIRLINE} strokeDasharray={`${Math.max(1, w * 0.03)} ${Math.max(0.8, w * 0.02)}`} />
          {feet.map((f, i) => (
            <line key={i} x1={0} y1={0} x2={f.x} y2={f.y} {...line} strokeWidth={HAIRLINE} />
          ))}
          <rect x={-roofW / 2} y={-roofD / 2} width={roofW} height={roofD} rx={radius(roofW, roofD, 0.04)} fill={fill} stroke={stroke} strokeWidth={BODY} />
          <line x1={-roofW / 2} y1={0} x2={roofW / 2} y2={0} {...line} />
        </g>
      );
    }

    case 'dogHouse': {
      // The flat roof from above, the walls under it thin, and the door: a gap in the front wall (+y), to one side.
      const side = w * 0.035;
      const front = d * 0.08;
      const back = d * 0.035;
      const x0 = -halfW + side;
      const x1 = halfW - side;
      const yBack = -halfD + back;
      const yFront = halfD - front;
      const doorW = (x1 - x0) * 0.34;
      // Its left edge: to the left of the front as one faces it, unless set to the right.
      const doorX = doorSide === 'right' ? x1 - (x1 - x0) * 0.08 - doorW : x0 + (x1 - x0) * 0.08;
      return (
        <g>
          {body(radius(w, d, 0.04))}
          <path
            d={`M ${doorX} ${yFront} L ${x0} ${yFront} L ${x0} ${yBack} L ${x1} ${yBack} L ${x1} ${yFront} L ${doorX + doorW} ${yFront}`}
            {...line}
            strokeWidth={HAIRLINE}
            strokeDasharray={`${Math.max(1, w * 0.03)} ${Math.max(0.8, w * 0.02)}`}
          />
          <line x1={doorX} y1={yFront - d * 0.04} x2={doorX} y2={yFront + d * 0.04} {...line} />
          <line x1={doorX + doorW} y1={yFront - d * 0.04} x2={doorX + doorW} y2={yFront + d * 0.04} {...line} />
          <path
            d={`M ${doorX + doorW / 2} ${yFront - d * 0.18} L ${doorX + doorW / 2} ${yFront + front * 0.4} M ${doorX + doorW * 0.32} ${yFront - front * 0.1} L ${doorX + doorW / 2} ${yFront + front * 0.4} L ${doorX + doorW * 0.68} ${yFront - front * 0.1}`}
            {...line}
            strokeWidth={HAIRLINE}
          />
        </g>
      );
    }

    case 'lamp': {
      const r = Math.min(w, d) / 2;
      return (
        <g>
          <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
          <circle cx={0} cy={0} r={r * 0.45} {...line} />
          {[0, 90, 180, 270].map((angle) => {
            const rad = (angle * Math.PI) / 180;
            return (
              <line
                key={angle}
                x1={Math.cos(rad) * r * 0.6}
                y1={Math.sin(rad) * r * 0.6}
                x2={Math.cos(rad) * r * 0.95}
                y2={Math.sin(rad) * r * 0.95}
                {...line}
                strokeWidth={HAIRLINE}
              />
            );
          })}
        </g>
      );
    }

    case 'soundbar': {
      // A long thin bar; the grille ticks are what stop it reading as a shelf.
      const ticks = clampCount(w, 0.09, 4, 14);
      return (
        <g>
          {body(radius(w, d, 0.3))}
          {Array.from({length: ticks}, (_, i) => {
            const x = -halfW + (w * (i + 0.5)) / ticks;
            return <line key={i} x1={x} y1={-halfD * 0.45} x2={x} y2={halfD * 0.45} {...line} strokeWidth={HAIRLINE} />;
          })}
        </g>
      );
    }

    case 'surroundSpeaker': {
      // Cabinet with a driver toward the front face.
      const r = Math.min(w, d) * 0.3;
      return (
        <g>
          {body(radius(w, d, 0.12))}
          <circle cx={0} cy={halfD * 0.2} r={r} {...line} />
          <circle cx={0} cy={halfD * 0.2} r={r * 0.32} fill={stroke} />
          <circle cx={0} cy={-halfD * 0.45} r={Math.max(0.6, r * 0.28)} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'subwoofer': {
      // Big box, big driver, plus the bass port that identifies it.
      const r = Math.min(w, d) * 0.3;
      return (
        <g>
          {body(radius(w, d, 0.08))}
          <circle cx={0} cy={-halfD * 0.12} r={r} {...line} strokeWidth={BODY} />
          <circle cx={0} cy={-halfD * 0.12} r={r * 0.45} {...line} />
          <circle cx={0} cy={-halfD * 0.12} r={r * 0.14} fill={stroke} />
          <circle cx={0} cy={halfD * 0.62} r={Math.max(0.8, r * 0.3)} {...line} strokeDasharray="2,2" />
        </g>
      );
    }

    case 'bluetoothSpeaker': {
      // Capsule: becomes a circle when the product is cylindrical.
      const grilles = clampCount(w, 0.045, 2, 6);
      return (
        <g>
          <rect
            x={-halfW}
            y={-halfD}
            width={w}
            height={d}
            rx={Math.min(halfW, halfD)}
            fill={fill}
            stroke={stroke}
            strokeWidth={BODY}
          />
          {Array.from({length: grilles}, (_, i) => {
            const x = -halfW + (w * (i + 1)) / (grilles + 1);
            return <line key={i} x1={x} y1={-halfD * 0.5} x2={x} y2={halfD * 0.5} {...line} strokeWidth={HAIRLINE} />;
          })}
        </g>
      );
    }

    case 'airPurifier': {
      // Fan blades: reads as moving air, versus the humidifier's droplet.
      const r = Math.min(w, d) * 0.34;
      return (
        <g>
          {body(radius(w, d, 0.3))}
          <circle cx={0} cy={0} r={r} {...line} />
          {[0, 120, 240].map((angle) => (
            <path
              key={angle}
              d={`M 0 0 q ${r * 0.9} ${-r * 0.25} ${r * 0.95} ${r * 0.5}`}
              transform={`rotate(${angle})`}
              {...line}
              strokeWidth={HAIRLINE}
            />
          ))}
          <circle cx={0} cy={0} r={Math.max(0.6, r * 0.16)} fill={stroke} />
        </g>
      );
    }

    case 'humidifier': {
      // Droplet plus a vapour wave.
      const s = Math.min(w, d);
      return (
        <g>
          {body(radius(w, d, 0.3))}
          <path
            d={`M 0 ${-s * 0.26} C ${s * 0.2} ${-s * 0.02} ${s * 0.16} ${s * 0.2} 0 ${s * 0.2} C ${-s * 0.16} ${s * 0.2} ${-s * 0.2} ${-s * 0.02} 0 ${-s * 0.26} Z`}
            fill={stroke}
            fillOpacity={0.25}
            stroke={stroke}
            strokeWidth={DETAIL}
          />
          <path
            d={`M ${-s * 0.28} ${s * 0.36} q ${s * 0.14} ${-s * 0.12} ${s * 0.28} 0 q ${s * 0.14} ${s * 0.12} ${s * 0.28} 0`}
            {...line}
            strokeWidth={HAIRLINE}
          />
        </g>
      );
    }

    case 'gameConsole': {
      // Console body standing on its round base, seen from above.
      const bodyW = w * 0.44;
      return (
        <g>
          <ellipse cx={0} cy={0} rx={halfW} ry={halfD * 0.9} fill={fill} stroke={stroke} strokeWidth={DETAIL} strokeDasharray="3,3" />
          <rect
            x={-bodyW / 2}
            y={-halfD * 0.78}
            width={bodyW}
            height={d * 0.78}
            rx={Math.max(0.8, bodyW * 0.18)}
            fill={fill}
            stroke={stroke}
            strokeWidth={BODY}
          />
          {/* The seam between the two side panels */}
          <line x1={0} y1={-halfD * 0.78} x2={0} y2={0} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'gameController': {
      // The gamepad silhouette: shoulders across the top, two grips below.
      const path =
        `M ${-halfW} ${-halfD * 0.55} ` +
        `Q ${-halfW} ${-halfD} ${-halfW * 0.52} ${-halfD} ` +
        `L ${halfW * 0.52} ${-halfD} ` +
        `Q ${halfW} ${-halfD} ${halfW} ${-halfD * 0.55} ` +
        `L ${halfW * 0.8} ${halfD * 0.2} ` +
        `Q ${halfW * 0.74} ${halfD} ${halfW * 0.36} ${halfD} ` +
        `Q ${halfW * 0.14} ${halfD * 0.8} 0 ${halfD * 0.35} ` +
        `Q ${-halfW * 0.14} ${halfD * 0.8} ${-halfW * 0.36} ${halfD} ` +
        `Q ${-halfW * 0.74} ${halfD} ${-halfW * 0.8} ${halfD * 0.2} Z`;
      const stick = Math.min(w, d) * 0.13;
      return (
        <g>
          <path d={path} fill={fill} stroke={stroke} strokeWidth={BODY} strokeLinejoin="round" />
          <circle cx={-halfW * 0.3} cy={halfD * 0.1} r={stick} {...line} strokeWidth={HAIRLINE} />
          <circle cx={halfW * 0.3} cy={halfD * 0.1} r={stick} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'chargingDock': {
      // Cradle slot plus contact pins.
      const slotW = w * 0.5;
      return (
        <g>
          {body(radius(w, d, 0.18))}
          <rect
            x={-slotW / 2}
            y={-halfD * 0.35}
            width={slotW}
            height={d * 0.32}
            rx={Math.max(0.5, d * 0.08)}
            fill={stroke}
            fillOpacity={0.22}
            stroke={stroke}
            strokeWidth={DETAIL}
          />
          <circle cx={-slotW * 0.2} cy={halfD * 0.45} r={Math.max(0.6, Math.min(w, d) * 0.06)} fill={stroke} />
          <circle cx={slotW * 0.2} cy={halfD * 0.45} r={Math.max(0.6, Math.min(w, d) * 0.06)} fill={stroke} />
        </g>
      );
    }

    case 'potRound':
    case 'potRect':
    case 'potBowlRound':
    case 'potBowlRect': {
      const isBowl = category === 'potBowlRound' || category === 'potBowlRect';
      const isRound = category === 'potRound' || category === 'potBowlRound';
      // A saucer is a wide flat dish; a pot has a narrow rim around soil.
      const rimFraction = isBowl ? 0.55 : 0.82;
      const rimDash = isBowl ? '4,3' : undefined;

      // The sprout is what separates a planted pot from a lamp or a plain
      // circle at a glance.
      const sprout = !isBowl && (
        <g stroke={stroke} strokeWidth={DETAIL} strokeLinecap="round" fill="none">
          <line x1={0} y1={Math.min(w, d) * 0.12} x2={0} y2={-Math.min(w, d) * 0.1} />
          <path d={`M 0 -${Math.min(w, d) * 0.02} q -${Math.min(w, d) * 0.13} -${Math.min(w, d) * 0.05} -${Math.min(w, d) * 0.15} -${Math.min(w, d) * 0.15}`} />
          <path d={`M 0 -${Math.min(w, d) * 0.02} q ${Math.min(w, d) * 0.13} -${Math.min(w, d) * 0.05} ${Math.min(w, d) * 0.15} -${Math.min(w, d) * 0.15}`} />
        </g>
      );

      if (isRound) {
        const r = Math.min(w, d) / 2;
        return (
          <g>
            <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
            <circle
              cx={0}
              cy={0}
              r={r * rimFraction}
              fill={isBowl ? 'none' : stroke}
              fillOpacity={isBowl ? 0 : 0.16}
              stroke={stroke}
              strokeWidth={DETAIL}
              strokeDasharray={rimDash}
            />
            {sprout}
          </g>
        );
      }

      const inset = Math.min(w, d) * (isBowl ? 0.22 : 0.09);
      return (
        <g>
          <rect
            x={-halfW}
            y={-halfD}
            width={w}
            height={d}
            rx={radius(w, d, 0.08)}
            fill={fill}
            stroke={stroke}
            strokeWidth={BODY}
          />
          <rect
            x={-halfW + inset}
            y={-halfD + inset}
            width={w - inset * 2}
            height={d - inset * 2}
            rx={Math.max(0.5, radius(w, d, 0.08) - inset * 0.5)}
            fill={isBowl ? 'none' : stroke}
            fillOpacity={isBowl ? 0 : 0.16}
            stroke={stroke}
            strokeWidth={DETAIL}
            strokeDasharray={rimDash}
          />
          {sprout}
        </g>
      );
    }

    case 'potRail': {
      // Two troughs of soil either side of the channel that takes the rail.
      const channel = d * 0.16;
      const inset = Math.min(w, d) * 0.08;
      const trough = (y: number) => (
        <rect
          x={-halfW + inset}
          y={y}
          width={w - inset * 2}
          height={halfD - channel / 2 - inset}
          rx={Math.max(0.5, radius(w, d, 0.06))}
          fill={stroke}
          fillOpacity={0.16}
          stroke={stroke}
          strokeWidth={DETAIL}
        />
      );
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} rx={radius(w, d, 0.08)} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {trough(-halfD + inset)}
          {trough(channel / 2)}
          <line x1={-halfW} y1={0} x2={halfW} y2={0} stroke={stroke} strokeWidth={DETAIL} strokeDasharray="3,2" />
        </g>
      );
    }

    case 'plant': {
      const r = Math.min(w, d) / 2;
      return (
        <g>
          <circle cx={0} cy={0} r={r * 0.34} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {[0, 60, 120, 180, 240, 300].map((angle) => {
            const rad = (angle * Math.PI) / 180;
            return (
              <ellipse
                key={angle}
                cx={Math.cos(rad) * r * 0.6}
                cy={Math.sin(rad) * r * 0.6}
                rx={r * 0.36}
                ry={r * 0.22}
                transform={`rotate(${angle} ${Math.cos(rad) * r * 0.6} ${Math.sin(rad) * r * 0.6})`}
                {...line}
                strokeWidth={HAIRLINE}
              />
            );
          })}
        </g>
      );
    }

    case 'tree': {
      // A crown seen from above, scalloped, and its trunk at the middle.
      const r = Math.min(w, d) / 2;
      const lobes = 9;
      const path = Array.from({length: lobes}, (_, i) => {
        const a0 = (i / lobes) * Math.PI * 2;
        const a1 = ((i + 1) / lobes) * Math.PI * 2;
        const [x1, y1] = [Math.cos(a1) * r * 0.86, Math.sin(a1) * r * 0.86];
        return `${i === 0 ? `M ${Math.cos(a0) * r * 0.86} ${Math.sin(a0) * r * 0.86}` : ''} A ${r * 0.2} ${r * 0.2} 0 0 1 ${x1} ${y1}`;
      }).join(' ');
      return (
        <g>
          <path d={`${path} Z`} fill={fill} stroke={stroke} strokeWidth={BODY} />
          <circle cx={0} cy={0} r={r * 0.08} {...line} />
        </g>
      );
    }

    case 'lawn':
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} rx={radius(w, d, 0.05)} fill={fill} stroke={stroke} strokeWidth={HAIRLINE} strokeDasharray="4 3" />
          {Array.from({length: 5}, (_, i) => (
            <path key={i} d={`M ${-halfW * 0.6 + i * halfW * 0.3} ${halfD * 0.15} l ${w * 0.02} ${-d * 0.08} l ${w * 0.02} ${d * 0.08}`} {...line} strokeWidth={HAIRLINE} />
          ))}
        </g>
      );

    case 'gardenBench':
      // Its slats, and its back along the rear.
      return (
        <g>
          {body(radius(w, d, 0.02))}
          {[0.3, 0.5, 0.7].map((share) => (
            <line key={share} x1={-halfW} y1={-halfD + d * share} x2={halfW} y2={-halfD + d * share} {...line} strokeWidth={HAIRLINE} />
          ))}
          <line x1={-halfW} y1={-halfD + d * 0.12} x2={halfW} y2={-halfD + d * 0.12} {...line} />
        </g>
      );

    case 'barbecue': {
      const r = Math.min(w * 0.6, d) / 2;
      return (
        <g>
          {body(radius(w, d, 0.04))}
          <circle cx={-halfW * 0.25} cy={0} r={r * 0.85} {...line} />
          {[-0.4, -0.15, 0.1].map((share) => (
            <line key={share} x1={-halfW * 0.25 + share * r * 2 + r * 0.25} y1={-r * 0.6} x2={-halfW * 0.25 + share * r * 2 + r * 0.25} y2={r * 0.6} {...line} strokeWidth={HAIRLINE} />
          ))}
        </g>
      );
    }

    case 'gardenShed':
      // Its walls, the roof's ridge, and its door at the front.
      return (
        <g>
          {body(0)}
          <line x1={-halfW} y1={-halfD} x2={halfW} y2={halfD} {...line} strokeWidth={HAIRLINE} strokeOpacity={0.4} />
          <line x1={-halfW * 0.6} y1={halfD} x2={-halfW * 0.6} y2={halfD - d * 0.2} {...line} />
          <line x1={-halfW * 0.05} y1={halfD} x2={-halfW * 0.05} y2={halfD - d * 0.2} {...line} />
        </g>
      );

    case 'trampoline': {
      const r = Math.min(w, d) / 2;
      return (
        <g>
          <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
          <circle cx={0} cy={0} r={r * 0.82} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    case 'raisedBed':
      return (
        <g>
          {body(radius(w, d, 0.02))}
          <rect x={-halfW + w * 0.08} y={-halfD + d * 0.1} width={w * 0.84} height={d * 0.8} {...line} strokeWidth={HAIRLINE} />
          {[0.3, 0.5, 0.7].map((share) => (
            <circle key={share} cx={-halfW + w * share} cy={0} r={Math.min(w, d) * 0.08} {...line} strokeWidth={HAIRLINE} />
          ))}
        </g>
      );

    case 'appliance': {
      const r = Math.min(w, d) * 0.26;
      return (
        <g>
          {body(radius(w, d, 0.05))}
          <circle cx={0} cy={0} r={r} {...line} />
          <circle cx={0} cy={0} r={r * 0.45} {...line} strokeWidth={HAIRLINE} />
        </g>
      );
    }

    default:
      return (
        <g>
          {body()}
          <line x1={-halfW} y1={-halfD} x2={halfW} y2={halfD} {...line} strokeWidth={HAIRLINE} strokeOpacity={0.5} />
          <line x1={halfW} y1={-halfD} x2={-halfW} y2={halfD} {...line} strokeWidth={HAIRLINE} strokeOpacity={0.5} />
        </g>
      );
  }
};

/**
 * An industrial item's symbol, in the manner of a layout or services drawing:
 * the footprint with what tells its kind at a glance (a rack's bays, a
 * conveyor's rollers, a truck's forks, the cross of a piece of plant) and,
 * where one is, the tag an equipment schedule would give it. Front is +y, as
 * for every symbol.
 */
const IndustrialGlyph: React.FC<{shape: SymbolShape; tag?: string; width: number; depth: number; stroke: string; fill: string}> = ({
  shape,
  tag,
  width: w,
  depth: d,
  stroke,
  fill,
}) => {
  const halfW = w / 2;
  const halfD = d / 2;
  const {BODY, DETAIL, HAIRLINE} = strokeWeights(w, d);
  const line = {stroke, strokeWidth: DETAIL, fill: 'none', strokeLinecap: 'round' as const};
  const hair = {...line, strokeWidth: HAIRLINE};
  const body = (r = radius(w, d, 0.04)) => <rect x={-halfW} y={-halfD} width={w} height={d} rx={r} fill={fill} stroke={stroke} strokeWidth={BODY} />;

  // The tag, as large as the symbol allows and never larger than lettering on a drawing would be.
  const label = (cx = 0, cy = 0, room = {w, d}) => {
    if (!tag) return null;
    const size = Math.min(room.d * 0.42, (room.w * 0.86) / (tag.length * 0.62), metresToUnits(0.32));
    if (size < metresToUnits(0.035)) return null;
    return (
      <text
        x={cx}
        y={cy}
        fontSize={size}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
        fill={stroke}
        stroke={fill}
        strokeWidth={size * 0.22}
        paintOrder="stroke"
        style={{pointerEvents: 'none', userSelect: 'none'}}
      >
        {tag}
      </text>
    );
  };

  switch (shape) {
    case 'machine': {
      // A housing inside the footprint: the guarding and covers of a machine.
      const inset = Math.min(w, d) * 0.12;
      return (
        <g>
          {body()}
          <rect x={-halfW + inset} y={-halfD + inset} width={w - inset * 2} height={d - inset * 2} rx={radius(w, d, 0.03)} {...hair} />
          {label(0, 0, {w: w - inset * 2, d: d - inset * 2})}
        </g>
      );
    }
    case 'bench':
    case 'counter': {
      // A bench's rail at the back; a counter's worktop overhang at the front.
      const y = shape === 'bench' ? -halfD + d * 0.14 : halfD - d * 0.24;
      return (
        <g>
          {body()}
          <line x1={-halfW} y1={y} x2={halfW} y2={y} {...line} />
          {label(0, shape === 'bench' ? d * 0.07 : -d * 0.12, {w, d: d * 0.7})}
        </g>
      );
    }
    case 'rack':
    case 'gondola': {
      // Bays of about 2.7 m for pallet racking, 1.33 m for shop shelving, each braced; a gondola has a spine down its length.
      const bay = shape === 'rack' ? 2.7 : 1.33;
      const bays = clampCount(w, bay, 1, 30);
      const step = w / bays;
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {Array.from({length: bays}, (_, i) => {
            const x0 = -halfW + step * i;
            return (
              <g key={i}>
                {i > 0 && <line x1={x0} y1={-halfD} x2={x0} y2={halfD} {...line} />}
                {shape === 'rack' && <line x1={x0} y1={halfD} x2={x0 + step} y2={-halfD} {...hair} strokeOpacity={0.6} />}
              </g>
            );
          })}
          {shape === 'gondola' && <line x1={-halfW} y1={0} x2={halfW} y2={0} {...line} />}
        </g>
      );
    }
    case 'conveyor': {
      // Rollers across it every 15 cm, and which way it runs.
      const rollers = Math.max(2, Math.min(60, Math.round(w / metresToUnits(0.15))));
      const step = w / rollers;
      const arrow = Math.min(d * 0.3, w * 0.12);
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {Array.from({length: rollers - 1}, (_, i) => (
            <line key={i} x1={-halfW + step * (i + 1)} y1={-halfD + d * 0.08} x2={-halfW + step * (i + 1)} y2={halfD - d * 0.08} {...hair} />
          ))}
          <path d={`M ${halfW - arrow * 2} ${-arrow} L ${halfW - arrow} 0 L ${halfW - arrow * 2} ${arrow}`} {...line} strokeWidth={BODY} />
        </g>
      );
    }
    case 'vehicle': {
      // The truck behind, its forks out in front.
      const forks = d * 0.34;
      const bodyD = d - forks;
      const tine = w * 0.14;
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={bodyD} rx={radius(w, bodyD, 0.18)} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {[-1, 1].map((side) => (
            <rect key={side} x={side * w * 0.3 - tine / 2} y={-halfD + bodyD} width={tine} height={forks} fill={stroke} fillOpacity={0.35} stroke={stroke} strokeWidth={HAIRLINE} />
          ))}
          {label(0, -halfD + bodyD / 2, {w, d: bodyD})}
        </g>
      );
    }
    case 'tank':
    case 'round': {
      // A vessel: round when it is about as wide as it is deep, a capsule when it lies long.
      const r = Math.min(w, d) / 2;
      const isRound = Math.abs(w - d) < Math.min(w, d) * 0.15;
      return (
        <g>
          {isRound ? (
            <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
          ) : (
            <rect x={-halfW} y={-halfD} width={w} height={d} rx={r} fill={fill} stroke={stroke} strokeWidth={BODY} />
          )}
          {shape === 'tank' && (isRound ? <circle cx={0} cy={0} r={r * 0.78} {...hair} /> : <rect x={-halfW + r * 0.22} y={-halfD + r * 0.22} width={w - r * 0.44} height={d - r * 0.44} rx={r * 0.78} {...hair} />)}
          {label(0, 0, {w: isRound ? r * 1.4 : w - r, d: isRound ? r * 1.4 : d})}
        </g>
      );
    }
    case 'cabinet': {
      // Doors meeting in the middle, or one door when it is narrow.
      const split = w > metresToUnits(0.55);
      return (
        <g>
          {body()}
          {split && <line x1={0} y1={halfD - d * 0.04} x2={0} y2={halfD - d * 0.3} {...line} />}
          {label(0, -d * 0.06, {w, d: d * 0.7})}
        </g>
      );
    }
    case 'unit': {
      // Plant, crossed as a services drawing crosses it, with its tag over the cross.
      return (
        <g>
          {body(radius(w, d, 0.02))}
          <line x1={-halfW} y1={-halfD} x2={halfW} y2={halfD} {...hair} strokeOpacity={0.55} />
          <line x1={halfW} y1={-halfD} x2={-halfW} y2={halfD} {...hair} strokeOpacity={0.55} />
          {label()}
        </g>
      );
    }
    case 'pallet': {
      // The top deck's boards.
      const boards = 5;
      return (
        <g>
          <rect x={-halfW} y={-halfD} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={BODY} />
          {Array.from({length: boards - 1}, (_, i) => (
            <line key={i} x1={-halfW} y1={-halfD + (d * (i + 1)) / boards} x2={halfW} y2={-halfD + (d * (i + 1)) / boards} {...hair} />
          ))}
        </g>
      );
    }
    case 'sink': {
      // A deep bowl one side, a drainer the other.
      const bowlW = w * 0.45;
      const inset = Math.min(w, d) * 0.12;
      return (
        <g>
          {body()}
          <rect x={-halfW + inset} y={-halfD + inset} width={bowlW} height={d - inset * 2} rx={radius(bowlW, d, 0.15)} {...line} />
          <circle cx={-halfW + inset + bowlW / 2} cy={0} r={Math.min(bowlW, d) * 0.06} {...hair} />
          {Array.from({length: 4}, (_, i) => {
            const x = -halfW + inset * 2 + bowlW + ((w - bowlW - inset * 3) * (i + 0.5)) / 4;
            return <line key={i} x1={x} y1={-halfD + inset * 1.5} x2={x} y2={halfD - inset * 1.5} {...hair} />;
          })}
        </g>
      );
    }
    case 'range': {
      // Burners, two deep and as many across as fit.
      const across = clampCount(w, 0.4, 1, 6);
      const r = Math.min(w / across, d / 2) * 0.3;
      return (
        <g>
          {body()}
          {Array.from({length: across * 2}, (_, i) => {
            const col = i % across;
            const row = Math.floor(i / across);
            return <circle key={i} cx={-halfW + (w * (col + 0.5)) / across} cy={-halfD + (d * (row + 0.5)) / 2} r={r} {...line} />;
          })}
        </g>
      );
    }
    case 'rail': {
      // The rail between its two feet, with hangers along it.
      const foot = Math.min(d * 0.3, w * 0.1);
      const hangers = clampCount(w, 0.12, 3, 20);
      return (
        <g>
          <line x1={-halfW + foot} y1={0} x2={halfW - foot} y2={0} {...line} strokeWidth={BODY * 1.4} />
          {[-1, 1].map((side) => (
            <circle key={side} cx={side * (halfW - foot)} cy={0} r={foot} fill={fill} stroke={stroke} strokeWidth={BODY} />
          ))}
          {Array.from({length: hangers}, (_, i) => {
            const x = -halfW + foot * 2 + ((w - foot * 4) * (i + 0.5)) / hangers;
            return <line key={i} x1={x} y1={-halfD * 0.8} x2={x} y2={halfD * 0.8} {...hair} strokeOpacity={0.6} />;
          })}
        </g>
      );
    }
    case 'bin': {
      // The lid hinged at the back, wheels under it.
      const r = Math.min(w, d) * 0.06;
      return (
        <g>
          {body()}
          <line x1={-halfW} y1={-halfD + d * 0.16} x2={halfW} y2={-halfD + d * 0.16} {...line} />
          {[-1, 1].map((side) => (
            <circle key={side} cx={side * (halfW - r * 2)} cy={-halfD + r * 1.6} r={r} fill={stroke} fillOpacity={0.5} />
          ))}
        </g>
      );
    }
    default:
      return body();
  }
};

/**
 * A heavier stroke along the front edge, the usual plan convention for showing
 * which way a piece faces. Only drawn where facing actually matters.
 */
export const ItemFrontEdge: React.FC<{
  category: ItemCategory;
  width: number;
  depth: number;
  stroke: string;
}> = ({category, width, depth, stroke}) => {
  if (!getCategory(category).oriented) return null;
  const {BODY} = strokeWeights(width, depth);

  return (
    <line
      x1={-width / 2}
      y1={depth / 2}
      x2={width / 2}
      y2={depth / 2}
      stroke={stroke}
      strokeWidth={BODY * 1.6}
      strokeLinecap="round"
      strokeOpacity={0.9}
    />
  );
};
