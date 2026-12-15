/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The interactive item layer drawn over the plan.
 *
 * Pointer events are captured on the item itself and stopped from bubbling, so
 * dragging a chair never turns into a pan of the whole drawing. All motion is
 * computed in metres — client pixels are divided back out through the current
 * zoom — which keeps a drag accurate at any magnification.
 */

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Item} from '../../types/items';
import {Guide} from '../../types/guides';
import {getCategory} from '../../data/itemCategories';
import {snapToGuides} from '../../data/guides';
import {METERS_TO_SVG} from '../../data/planScale';
import {rotationPivot, TurnOptions} from '../hooks/useItems';
import {ItemFrontEdge, ItemGlyph} from './ItemGlyph';

interface ItemLayerProps {
  items: Item[];
  selectedId: string | null;
  selectedIds: string[];
  onSelect: (id: string | null, additive?: boolean) => void;
  onMove: (id: string, position: {x: number; y: number}) => void;
  onSetRotation: (id: string, degrees: number, options?: TurnOptions) => void;
  onRotate: (id: string, delta: number, options?: TurnOptions) => void;
  onRemove: (id: string) => void;
  /** Lines a dragged piece snaps its edge or centre onto. */
  guides?: Guide[];
  snapToGuides?: boolean;
  /** Which guides the piece being dragged is snapped onto, to show them; empty when none. */
  onGuideSnap?: (ids: string[]) => void;
  toSvgX: (metres: number) => number;
  toSvgY: (metres: number) => number;
  zoom: number;
  /** Needed to locate an item on screen when resolving a rotation drag. */
  pan: {x: number; y: number};
  /** Suppresses interaction while another tool owns the pointer. */
  locked?: boolean;
}

const POSITION_SNAP_M = 0.05;
/** A picked or hovered piece's caption: its name, then its size and turn. */
const CAPTION_HEIGHT = 26;
/** A turn goes a degree at a time; with Shift held, a drag goes 15° at a time. */
const ROTATION_STEP_DEG = 1;
const ROTATION_COARSE_DEG = 15;
/** How near, on screen, a dragged piece must come to a guide to snap onto it. */
const GUIDE_SNAP_PX = 8;

const COLOURS = {
  idle: {stroke: '#fbbf24', fill: 'rgba(251,191,36,0.10)'},
  hover: {stroke: '#fcd34d', fill: 'rgba(252,211,77,0.18)'},
  selected: {stroke: '#fb7185', fill: 'rgba(251,113,133,0.16)'},
  /** Not picked, but in the same assembly as something that is. */
  linked: {stroke: '#c084fc', fill: 'rgba(192,132,252,0.14)'},
};

type DragState =
  | {kind: 'move'; id: string; pointerId: number; originX: number; originY: number; startX: number; startY: number}
  | {
      kind: 'rotate';
      id: string;
      pointerId: number;
      /** What it turns about: the piece, or its group's main element. */
      pivotX: number;
      pivotY: number;
      /** The pointer's angle round the pivot when the drag began, and the piece's rotation then. */
      startAngle: number;
      startRotation: number;
      alone: boolean;
    };

function snap(value: number, step: number) {
  return Math.round(value / step) * step;
}

export const ItemLayer: React.FC<ItemLayerProps> = ({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onMove,
  onSetRotation,
  onRotate,
  onRemove,
  guides = [],
  snapToGuides: snapping = true,
  onGuideSnap,
  toSvgX,
  toSvgY,
  zoom,
  pan,
  locked = false,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const svgRootRef = useRef<SVGSVGElement | null>(null);

  const metresPerPixel = 1 / (zoom * METERS_TO_SVG);

  // Assemblies with at least one member picked: their other members are shown
  // as linked, because they will move too.
  const linkedAssemblies = useMemo(() => {
    const ids = new Set<string>();
    for (const item of items) {
      if (item.assemblyId && selectedIds.includes(item.id)) ids.add(item.assemblyId);
    }
    return ids;
  }, [items, selectedIds]);

  // A piece inside another, a plant in its pot, is drawn over it and often
  // larger (a 60 cm arborvitae in a 38 cm pot), so it would take every click
  // meant for the pot. It answers only in its middle, a disc 60% of the pot
  // across; the ring round it, about 8 cm on a 38 cm pot, is the pot's.
  const insideHit = useMemo(() => {
    const radii = new Map<string, number>();
    for (const item of items) {
      if (item.attachment?.relation !== 'inside') continue;
      const host = items.find((entry) => entry.id === item.attachment!.toId && !entry.hidden);
      if (!host) continue;
      const across = Math.min(host.dimensions.width, host.dimensions.depth, item.dimensions.width, item.dimensions.depth);
      radii.set(item.id, across * 0.3 * METERS_TO_SVG);
    }
    return radii;
  }, [items]);

  const assemblyLinks = useMemo(() => {
    const links: {key: string; x1: number; y1: number; x2: number; y2: number}[] = [];

    for (const assemblyId of linkedAssemblies) {
      const members = items.filter((item) => item.assemblyId === assemblyId);
      if (members.length < 2) continue;

      // Star from the centre keeps the count linear rather than quadratic.
      const cx = members.reduce((sum, item) => sum + item.placement.x, 0) / members.length;
      const cy = members.reduce((sum, item) => sum + item.placement.y, 0) / members.length;
      for (const member of members) {
        links.push({key: `${assemblyId}-${member.id}`, x1: cx, y1: cy, x2: member.placement.x, y2: member.placement.y});
      }
    }

    return links;
  }, [items, linkedAssemblies]);

  // Keyboard shortcuts for the selected item. Ignored while a text field has
  // focus, so typing a name in the registry does not nudge the plan.
  useEffect(() => {
    if (!selectedId) return undefined;

    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey) return;

      const item = items.find((entry) => entry.id === selectedId);
      if (!item) return;

      const step = event.shiftKey ? 0.5 : 0.05;

      switch (event.key) {
        // A degree a turn; with Alt, the piece alone, not its group.
        case 'r':
          onRotate(selectedId, ROTATION_STEP_DEG, {alone: event.altKey});
          break;
        case 'R':
          onRotate(selectedId, -ROTATION_STEP_DEG, {alone: event.altKey});
          break;
        case 'Delete':
        case 'Backspace':
          onRemove(selectedId);
          break;
        case 'Escape':
          onSelect(null);
          break;
        case 'ArrowLeft':
          onMove(selectedId, {x: item.placement.x - step, y: item.placement.y});
          break;
        case 'ArrowRight':
          onMove(selectedId, {x: item.placement.x + step, y: item.placement.y});
          break;
        case 'ArrowUp':
          onMove(selectedId, {x: item.placement.x, y: item.placement.y - step});
          break;
        case 'ArrowDown':
          onMove(selectedId, {x: item.placement.x, y: item.placement.y + step});
          break;
        default:
          return;
      }

      event.preventDefault();
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedId, items, onRotate, onRemove, onSelect, onMove]);

  // Live values for the window-level drag handlers. They are attached once per
  // drag and must not close over a stale render.
  const latestRef = useRef({metresPerPixel, onMove, onSetRotation, toSvgX, toSvgY, zoom, pan, items, guides, snapping, onGuideSnap});
  latestRef.current = {metresPerPixel, onMove, onSetRotation, toSvgX, toSvgY, zoom, pan, items, guides, snapping, onGuideSnap};

  const detachRef = useRef<(() => void) | null>(null);

  const endDrag = useCallback(() => {
    dragRef.current = null;
    detachRef.current?.();
    detachRef.current = null;
    latestRef.current.onGuideSnap?.([]);
  }, []);

  /** The pointer's angle round a plan point, in plan degrees: 0 points up the screen, clockwise. */
  const angleAround = (clientX: number, clientY: number, x: number, y: number) => {
    const live = latestRef.current;
    const svg = svgRootRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const screenX = rect.left + live.pan.x + live.toSvgX(x) * live.zoom;
    const screenY = rect.top + live.pan.y + live.toSvgY(y) * live.zoom;
    return (Math.atan2(clientY - screenY, clientX - screenX) * 180) / Math.PI + 90;
  };

  /**
   * Drags are tracked on the window rather than through pointer capture on the
   * element. The rotation handle re-renders on every angle change, and a
   * captured element that React replaces loses the capture silently — the
   * pointerup then never arrives and the piece keeps turning with the button
   * already released.
   */
  const beginDrag = useCallback(
    (state: DragState) => {
      detachRef.current?.();
      dragRef.current = state;

      const move = (event: PointerEvent) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;

        // Belt and braces: if no button is down any more, the release was
        // missed. Stop instead of spinning on.
        if (event.buttons === 0) {
          endDrag();
          return;
        }

        const live = latestRef.current;

        if (drag.kind === 'move') {
          const dx = (event.clientX - drag.originX) * live.metresPerPixel;
          const dy = (event.clientY - drag.originY) * live.metresPerPixel;
          const step = event.altKey ? 0.01 : POSITION_SNAP_M;
          let target = {x: snap(drag.startX + dx, step), y: snap(drag.startY + dy, step)};
          // A guide near the piece's edge or centre wins over the grid.
          const item = live.items.find((entry) => entry.id === drag.id);
          if (item && live.snapping && live.guides.length) {
            const snapped = snapToGuides(item, target, live.guides, GUIDE_SNAP_PX * live.metresPerPixel);
            target = {x: Number(snapped.x.toFixed(4)), y: Number(snapped.y.toFixed(4))};
            live.onGuideSnap?.(snapped.guides);
          }
          live.onMove(drag.id, target);
          return;
        }

        // The turn so far, measured round the pivot, added to where it started.
        const turned = drag.startRotation + angleAround(event.clientX, event.clientY, drag.pivotX, drag.pivotY) - drag.startAngle;
        const step = event.shiftKey ? ROTATION_COARSE_DEG : ROTATION_STEP_DEG;
        live.onSetRotation(drag.id, snap(turned, step), {alone: drag.alone});
      };

      const stop = () => endDrag();

      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
      // Alt-tabbing away mid-drag must not leave the piece attached to the cursor.
      window.addEventListener('blur', stop);

      detachRef.current = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        window.removeEventListener('blur', stop);
      };
    },
    [endDrag],
  );

  useEffect(() => () => detachRef.current?.(), []);

  const beginMove = useCallback(
    (event: React.PointerEvent<SVGGElement>, item: Item) => {
      if (locked || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      beginDrag({
        kind: 'move',
        id: item.id,
        pointerId: event.pointerId,
        originX: event.clientX,
        originY: event.clientY,
        startX: item.placement.x,
        startY: item.placement.y,
      });

      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      // Shift-clicking an already-picked item would drop it mid-drag, so only
      // extend the selection when the item is not already in it.
      if (additive) {
        if (!selectedIds.includes(item.id)) onSelect(item.id, true);
      } else if (!selectedIds.includes(item.id)) {
        onSelect(item.id);
      }
    },
    [locked, onSelect, selectedIds, beginDrag],
  );

  const beginRotate = useCallback(
    (event: React.PointerEvent<SVGGElement>, item: Item) => {
      if (locked || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      // Alt turns this piece alone; otherwise its group turns with it.
      const alone = event.altKey;
      const pivot = rotationPivot(items, item.id, {alone}) ?? {x: item.placement.x, y: item.placement.y};
      beginDrag({
        kind: 'rotate',
        id: item.id,
        pointerId: event.pointerId,
        pivotX: pivot.x,
        pivotY: pivot.y,
        startAngle: angleAround(event.clientX, event.clientY, pivot.x, pivot.y),
        startRotation: item.placement.rotation,
        alone,
      });
      // Selection toggles, and the handle only exists while the piece is
      // selected — re-selecting here would deselect it and unmount the handle
      // the instant it is grabbed.
      if (!selectedIds.includes(item.id)) onSelect(item.id);
    },
    [locked, onSelect, selectedIds, beginDrag, items],
  );

  return (
    <g
      id="layer-items"
      // The window-level drag handlers need the owning SVG to convert screen
      // coordinates, and the layer itself is the stable way to reach it.
      ref={(element) => {
        svgRootRef.current = element?.ownerSVGElement ?? null;
      }}
    >
      {/* Tie-lines between the members of a selected assembly, so it is
          obvious what will travel with the piece under the cursor. */}
      {assemblyLinks.map((link) => (
        <line
          key={link.key}
          x1={toSvgX(link.x1)}
          y1={toSvgY(link.y1)}
          x2={toSvgX(link.x2)}
          y2={toSvgY(link.y2)}
          stroke={COLOURS.linked.stroke}
          strokeWidth={1}
          strokeDasharray="4,4"
          strokeOpacity={0.8}
          pointerEvents="none"
        />
      ))}

      {items.filter((item) => !item.hidden).map((item) => {
        const isSelected = selectedIds.includes(item.id);
        const isPrimary = item.id === selectedId;
        const isHovered = item.id === hoveredId;
        const isLinked = !isSelected && Boolean(item.assemblyId) && linkedAssemblies.has(item.assemblyId!);
        const palette = isSelected
          ? COLOURS.selected
          : isLinked
          ? COLOURS.linked
          : isHovered
          ? COLOURS.hover
          : COLOURS.idle;

        const w = item.dimensions.width * METERS_TO_SVG;
        const d = item.dimensions.depth * METERS_TO_SVG;
        const cx = toSvgX(item.placement.x);
        const cy = toSvgY(item.placement.y);
        const handleOffset = d / 2 + 22;

        return (
          <g
            key={item.id}
            transform={`translate(${cx}, ${cy}) rotate(${item.placement.rotation})`}
            style={{cursor: locked ? 'default' : 'move'}}
            onPointerDown={(event) => beginMove(event, item)}
            // Chromium still dispatches the compatibility mousedown after a
            // cancelled pointerdown, and the plan starts panning on mousedown.
            onMouseDown={(event) => event.stopPropagation()}
            onMouseEnter={() => setHoveredId(item.id)}
            onMouseLeave={() => setHoveredId((current) => (current === item.id ? null : current))}
          >
            {/* Where a piece inside another answers the pointer: its middle only. */}
            {insideHit.has(item.id) && (
              <circle cx={0} cy={0} r={insideHit.get(item.id)} fill="transparent" data-testid="inside-hit" />
            )}
            {/* Something on the ceiling is drawn dashed, as a plan draws what is overhead. */}
            <g
              strokeDasharray={item.ceilingMounted ? '6,4' : undefined}
              pointerEvents={insideHit.has(item.id) ? 'none' : undefined}
            >
              <ItemGlyph
                category={item.category}
                width={w}
                depth={d}
                stroke={palette.stroke}
                fill={palette.fill}
                doorSide={item.doorSide}
              />
              <ItemFrontEdge category={item.category} width={w} depth={d} stroke={palette.stroke} />
            </g>

            {/* A guessed footprint is marked, so it is never mistaken for a
                measured one. */}
            {item.dimensionsEstimated && (
              <rect
                x={-w / 2 - 3}
                y={-d / 2 - 3}
                width={w + 6}
                height={d + 6}
                fill="none"
                stroke={palette.stroke}
                strokeWidth={1}
                strokeDasharray="3,4"
                strokeOpacity={0.7}
                pointerEvents="none"
              />
            )}

            {isPrimary && (
              <>
                {/* Rotation handle, behind the piece. Only on the most recent
                    pick, so a multi-selection does not sprout handles. */}
                <line
                  x1={0}
                  y1={-d / 2}
                  x2={0}
                  y2={-handleOffset}
                  stroke={COLOURS.selected.stroke}
                  strokeWidth={1.2}
                  strokeDasharray="3,3"
                  pointerEvents="none"
                />
                <g
                  onPointerDown={(event) => beginRotate(event, item)}
                  onMouseDown={(event) => event.stopPropagation()}
                  style={{cursor: 'grab'}}
                >
                  <circle cx={0} cy={-handleOffset} r={9} fill="#0f172a" fillOpacity={0.9} stroke={COLOURS.selected.stroke} strokeWidth={1.6} />
                  <path
                    d="M -4 -3 A 5 5 0 1 1 -1 4"
                    transform={`translate(0, ${-handleOffset})`}
                    fill="none"
                    stroke={COLOURS.selected.stroke}
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                  <path d="M -6 -5 L -4 -1 L -1 -4 Z" transform={`translate(0, ${-handleOffset})`} fill={COLOURS.selected.stroke} />
                </g>
              </>
            )}

            {(isSelected || isHovered) && (() => {
              // Upright whatever the piece's turn, clear of the piece as it is turned, and below it unless the
              // rotation handle, which sticks out of its back, points down there: then above it.
              const turn = (item.placement.rotation * Math.PI) / 180;
              const halfTall = Math.abs((w / 2) * Math.sin(turn)) + Math.abs((d / 2) * Math.cos(turn));
              const above = isPrimary && -Math.cos(turn) > 0.3;
              const top = above ? -halfTall - 6 - CAPTION_HEIGHT : halfTall + 6;
              // Sized to the name as shown, cut at 30 characters: a shop's long name made a box the width of the plan.
              const shown = item.name.length > 30 ? `${item.name.slice(0, 29)}…` : item.name;
              return (
                <g transform={`rotate(${-item.placement.rotation})`} pointerEvents="none" data-caption={above ? 'above' : 'below'}>
                  <rect
                    x={-Math.max(58, shown.length * 3.1)}
                    y={top}
                    width={Math.max(116, shown.length * 6.2)}
                    height={CAPTION_HEIGHT}
                    rx={4}
                    fill="#0f172a"
                    fillOpacity={0.92}
                    stroke={palette.stroke}
                    strokeWidth={0.8}
                  />
                  <text x={0} y={top + 11} fill="#e2e8f0" fontSize={10} fontWeight={700} textAnchor="middle">
                    {shown}
                  </text>
                  <text x={0} y={top + 21} fill={palette.stroke} fontSize={9} fontFamily="monospace" textAnchor="middle">
                    {item.dimensions.width.toFixed(2)} × {item.dimensions.depth.toFixed(2)} m
                    {item.dimensionsEstimated ? ' (est.)' : ''}
                    {` · ${Math.round(item.placement.rotation)}°`}
                  </text>
                </g>
              );
            })()}
          </g>
        );
      })}
    </g>
  );
};
