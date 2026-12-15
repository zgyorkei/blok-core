/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The guides over the plan: dashed stretches of line to place items by.
 * A guide is moved by its line, stretched or swung by either end, and turned
 * about its middle by the handle off its end, as a piece is. Once
 * picked, the arrow keys nudge it and R turns it. It shows how far it is from
 * the walls of the room it is in, which is what placing by it needs: the sofa
 * 80 cm off the wall, the bed centred.
 */

import React, {useCallback, useEffect, useRef} from 'react';
import {Guide} from '../../types/guides';
import {guideEnds, guideKind, guideNormal, normaliseGuideAngle, sidesOf, wallDistances, withEnd} from '../../data/guides';
import {METERS_TO_SVG} from '../../data/planScale';

export const GUIDE_COLOUR = '#22d3ee';
const PICKED_COLOUR = '#f0abfc';
const SNAPPED_COLOUR = '#fb923c';
/** A turn of the handle or of R, and with Shift held, as for items. */
const TURN_STEP_DEG = 1;
const TURN_COARSE_DEG = 15;
/** How far, on screen, the turning handle sits from the guide's middle. */
const HANDLE_PX = 34;

interface Props {
  guides: Guide[];
  selectedId: string | null;
  /** Guides a piece being dragged is snapped onto. */
  activeIds: string[];
  onSelect: (id: string | null) => void;
  onChange: (guide: Guide) => void;
  onRemove: (id: string) => void;
  toSvgX: (m: number) => number;
  toSvgY: (m: number) => number;
  zoom: number;
  locked?: boolean;
}

type Grip = 'line' | 'end0' | 'end1' | 'turn';

const metres = (value: number) => `${value.toFixed(2).replace('.', ',')} m`;

/** A guide's own caption: its label, or how long it is. Where it runs is in the Guides tab. */
export function guideCaption(guide: Guide): string {
  return guide.label || metres(guide.length);
}

const snapTo = (value: number, step: number) => Math.round(value / step) * step;

export const GuideLayer: React.FC<Props> = ({guides, selectedId, activeIds, onSelect, onChange, onRemove, toSvgX, toSvgY, zoom, locked}) => {
  const live = useRef({guides, onChange, zoom});
  live.current = {guides, onChange, zoom};
  const detach = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    detach.current?.();
    detach.current = null;
  }, []);
  useEffect(() => () => detach.current?.(), []);

  const begin = (event: React.PointerEvent, guide: Guide, grip: Grip) => {
    if (locked || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    onSelect(guide.id);
    const pointerId = event.pointerId;
    const originX = event.clientX;
    const originY = event.clientY;
    const start = guide;
    const ends = guideEnds(guide);
    // The middle on screen, to turn about: the drawing's own transform says where.
    const m = (event.currentTarget as SVGGraphicsElement).getScreenCTM();
    const cx = toSvgX(guide.x);
    const cy = toSvgY(guide.y);
    const pivot = m ? {x: m.a * cx + m.c * cy + m.e, y: m.b * cx + m.d * cy + m.f} : {x: originX, y: originY};
    const startTurn = Math.atan2(originY - pivot.y, originX - pivot.x);

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (e.buttons === 0) return stop();
      const current = live.current.guides.find((g) => g.id === start.id);
      if (!current) return stop();
      const perMetre = live.current.zoom * METERS_TO_SVG;
      const dx = (e.clientX - originX) / perMetre;
      const dy = (e.clientY - originY) / perMetre;
      // To the centimetre; with Alt held, to the millimetre.
      const step = e.altKey ? 0.001 : 0.01;
      const round = (v: number) => Number(snapTo(v, step).toFixed(3));
      if (grip === 'line') {
        live.current.onChange({...current, x: round(start.x + dx), y: round(start.y + dy)});
      } else if (grip === 'turn') {
        const turned = start.angle + ((Math.atan2(e.clientY - pivot.y, e.clientX - pivot.x) - startTurn) * 180) / Math.PI;
        live.current.onChange({...current, angle: normaliseGuideAngle(snapTo(turned, e.shiftKey ? TURN_COARSE_DEG : TURN_STEP_DEG))});
      } else {
        const end = grip === 'end0' ? 0 : 1;
        const from = ends[end];
        const to = {x: round(from.x + dx), y: round(from.y + dy)};
        // From where the drag began, so the far end stays exactly put.
        live.current.onChange(withEnd({...start, label: current.label}, end, to, e.shiftKey ? TURN_COARSE_DEG : undefined));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    detach.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
    };
  };

  // The picked guide: arrows nudge it a centimetre (Shift: ten), R turns it a
  // degree (Shift+R back), Delete removes it.
  useEffect(() => {
    if (!selectedId) return undefined;
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey) return;
      const guide = live.current.guides.find((g) => g.id === selectedId);
      if (!guide) return;
      const step = event.shiftKey ? 0.1 : 0.01;
      const moves: Record<string, [number, number]> = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
      if (moves[event.key]) {
        const [dx, dy] = moves[event.key];
        live.current.onChange({...guide, x: Number((guide.x + dx).toFixed(3)), y: Number((guide.y + dy).toFixed(3))});
      } else if (event.key === 'r' || event.key === 'R') {
        live.current.onChange({...guide, angle: normaliseGuideAngle(guide.angle + (event.key === 'r' ? TURN_STEP_DEG : -TURN_STEP_DEG))});
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        onRemove(guide.id);
      } else if (event.key === 'Escape') {
        onSelect(null);
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedId, onRemove, onSelect]);

  const px = 1 / zoom; // one screen pixel, in the drawing's units
  return (
    <g id="layer-guides">
      {guides.map((guide) => {
        const [e0, e1] = guideEnds(guide);
        const a = {x: toSvgX(e0.x), y: toSvgY(e0.y)};
        const b = {x: toSvgX(e1.x), y: toSvgY(e1.y)};
        const at = {x: toSvgX(guide.x), y: toSvgY(guide.y)};
        const n = guideNormal(guide);
        const picked = guide.id === selectedId;
        const snapped = activeIds.includes(guide.id);
        const colour = snapped ? SNAPPED_COLOUR : picked ? PICKED_COLOUR : GUIDE_COLOUR;
        const caption = guideCaption(guide);
        // The caption by its first end, on one side and clear of the line
        // whatever its angle; the turning handle by the other end, on the other
        // side. The middle is left to the distances to the walls.
        const chipW = caption.length * 6.6 + 10;
        const chipH = 16;
        const clear = 8 + Math.abs(n.x) * (chipW / 2) + Math.abs(n.y) * (chipH / 2);
        const chip = {x: a.x + n.x * clear * px, y: a.y + n.y * clear * px};
        const handle = {x: b.x - n.x * HANDLE_PX * px, y: b.y - n.y * HANDLE_PX * px};
        const cursor = locked ? 'default' : 'move';
        return (
          <g key={guide.id} data-guide={guide.id} data-kind={guideKind(guide)}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={colour} strokeWidth={picked || snapped ? 2 : 1.3}
              strokeDasharray={picked || snapped ? undefined : '8,5'} vectorEffect="non-scaling-stroke" strokeOpacity={0.9} pointerEvents="none" />
            {/* A wide, invisible line to grab it by. */}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke"
              style={{cursor}} onPointerDown={(event) => begin(event, guide, 'line')} onMouseDown={(event) => event.stopPropagation()}>
              <title>{`${caption}: drag to move it, or drag an end to stretch it`}</title>
            </line>
            <circle cx={at.x} cy={at.y} r={4 * px} fill={colour} stroke="#0f172a" strokeWidth={1.5 * px} style={{cursor}}
              data-grip="middle" onPointerDown={(event) => begin(event, guide, 'line')} onMouseDown={(event) => event.stopPropagation()} />
            {/* Its ends: drag one to stretch or swing the guide about the other. */}
            {([a, b] as const).map((end, i) => (
              <rect key={i} x={end.x - 5 * px} y={end.y - 5 * px} width={10 * px} height={10 * px} rx={2 * px}
                fill={picked ? colour : '#0f172a'} fillOpacity={picked ? 1 : 0.9} stroke={colour} strokeWidth={1.5 * px}
                style={{cursor: locked ? 'default' : 'crosshair'}} data-grip={`end${i}`}
                onPointerDown={(event) => begin(event, guide, i === 0 ? 'end0' : 'end1')} onMouseDown={(event) => event.stopPropagation()}>
                <title>Drag to stretch or swing it; Shift keeps it to 15° steps</title>
              </rect>
            ))}
            {picked && !locked && (
              <g data-grip="turn" onPointerDown={(event) => begin(event, guide, 'turn')} onMouseDown={(event) => event.stopPropagation()} style={{cursor: 'grab'}}>
                <line x1={b.x} y1={b.y} x2={handle.x} y2={handle.y} stroke={colour} strokeWidth={1.2} strokeDasharray="3,3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                <g transform={`translate(${handle.x}, ${handle.y}) scale(${px})`}>
                  <circle r={9} fill="#0f172a" fillOpacity={0.9} stroke={colour} strokeWidth={1.6} />
                  <path d="M -4 -3 A 5 5 0 1 1 -1 4" fill="none" stroke={colour} strokeWidth={1.6} strokeLinecap="round" />
                  <path d="M -6 -5 L -4 -1 L -1 -4 Z" fill={colour} />
                  <title>Drag to turn it about its middle; Shift for 15° steps</title>
                </g>
              </g>
            )}
            <g transform={`translate(${chip.x}, ${chip.y}) scale(${px})`} pointerEvents="none">
              <rect x={-chipW / 2} y={-chipH / 2} width={chipW} height={chipH} rx={3} fill="#0f172a" fillOpacity={0.88} stroke={colour} strokeWidth={0.8} />
              <text x={0} y={4} fontSize={11} textAnchor="middle" fontFamily="ui-monospace, monospace" fill={colour}>
                {caption}
              </text>
            </g>
            {picked && <Distances guide={guide} toSvgX={toSvgX} toSvgY={toSvgY} px={px} colour={colour} />}
          </g>
        );
      })}
    </g>
  );
};

/** How far the picked guide is from its room's walls, square to it, both ways. */
const Distances: React.FC<{guide: Guide; toSvgX: (m: number) => number; toSvgY: (m: number) => number; px: number; colour: string}> = ({
  guide,
  toSvgX,
  toSvgY,
  px,
  colour,
}) => {
  const found = wallDistances(guide);
  if (!found) return null;
  const n = guideNormal(guide);
  const [aheadSide, behindSide] = sidesOf(guide);
  return (
    <g data-testid="guide-distances" pointerEvents="none">
      {([
        [found.ahead, 1, aheadSide],
        [found.behind, -1, behindSide],
      ] as const).map(([distance, sign, side]) => {
        if (distance === null) return null;
        const end = {x: guide.x + n.x * sign * distance, y: guide.y + n.y * sign * distance};
        const mid = {x: guide.x + (n.x * sign * distance) / 2, y: guide.y + (n.y * sign * distance) / 2};
        return (
          <g key={sign}>
            <line x1={toSvgX(guide.x)} y1={toSvgY(guide.y)} x2={toSvgX(end.x)} y2={toSvgY(end.y)} stroke={colour} strokeWidth={1}
              strokeDasharray="2,3" vectorEffect="non-scaling-stroke" />
            <circle cx={toSvgX(end.x)} cy={toSvgY(end.y)} r={3 * px} fill={colour} />
            <g transform={`translate(${toSvgX(mid.x)}, ${toSvgY(mid.y)}) scale(${px})`}>
              <rect x={-30} y={-9} width={60} height={16} rx={3} fill="#0f172a" fillOpacity={0.9} />
              <text x={0} y={3} fontSize={11} textAnchor="middle" fontFamily="ui-monospace, monospace" fill={colour} data-side={side}>
                {metres(distance)}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
};
