/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useRef } from 'react';
import { APARTMENT_DATA, BALCONY_ROOM_ID } from '../../data/floorplanData';
import { DerivedDoors, DerivedFixtures, DerivedWalls, DerivedWindows } from './DerivedPlanLayers';
import { ServiceLayer } from './ServiceLayers';
import { StructureLayer } from './StructureLayer';
import { GUIDE_COLOUR, GuideLayer } from './GuideLayer';
import { WallEditLayer } from './WallEditLayer';
import { Guide } from '../../types/guides';
import { RoomData, Point2D } from '../../types/floorplan';
import { METERS_TO_SVG } from '../../data/planScale';
import { ItemLayer } from '../items/ItemLayer';
import { UseItemsResult } from '../hooks/useItems';
import { Point, usePinchZoom } from '../hooks/usePinchZoom';
import { wallFootprint } from '../../data/footprints';
import { describeBalustrade, parapetSegments, ParapetSegment } from '../../data/terrace';
import { Balustrade, BalustradeKind } from '../../types/terrace';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

/** The items registry as the plan uses it: a read-only one does for the viewer (src/viewer). */
export type PlanRegistry = Pick<UseItemsResult, 'items' | 'selectedId' | 'selectedIds' | 'select' | 'move' | 'setRotation' | 'rotate' | 'remove'>;

/** Shared by the buttons and the pinch gesture, so both stop in the same place. */
export const MIN_PLAN_ZOOM = 0.4;
export const MAX_PLAN_ZOOM = 3.0;

/** Where the plan's origin is drawn, before the pan and zoom: room for the balcony's overhang. */
export const PLAN_OFFSET = {x: 220, y: 160};

/**
 * The terrace edge from above: glass as a pale translucent band with its
 * handrail, bars as a dotted line of bar heads, a solid wall as wall.
 */
const TERRACE_EDGE_STYLE: Record<
  BalustradeKind,
  {fill: string; fillOpacity: number; stroke: string; rail?: {stroke: string; width: number; dash?: string}}
> = {
  glass: {fill: '#38bdf8', fillOpacity: 0.3, stroke: '#7dd3fc', rail: {stroke: '#e0f2fe', width: 1}},
  bars: {fill: '#0f172a', fillOpacity: 0.35, stroke: '#64748b', rail: {stroke: '#cbd5e1', width: 4, dash: '1.5,3'}},
  solid: {fill: '#0f172a', fillOpacity: 1, stroke: '#475569'},
  solidRailing: {fill: '#0f172a', fillOpacity: 1, stroke: '#475569', rail: {stroke: '#94a3b8', width: 3, dash: '1.5,3'}},
};

/**
 * A segment's ends, each pushed out by half its thickness where it meets
 * another stretch of the edge, so the corners close instead of leaving a
 * notch. A free end, against the facade, is left where it is.
 */
function joinedEnds(segment: ParapetSegment): [Point2D, Point2D] {
  const half = segment.thickness / 2;
  const meets = (point: Point2D) =>
    parapetSegments().some(
      (other) =>
        other.id !== segment.id &&
        [other.start, other.end].some((end) => Math.hypot(end.x - point.x, end.y - point.y) < 0.02),
    );
  const push = (point: Point2D, sign: number) =>
    meets(point)
      ? {x: point.x + segment.direction.x * half * sign, y: point.y + segment.direction.y * half * sign}
      : point;
  return [push(segment.start, -1), push(segment.end, 1)];
}

interface FloorPlanSVGProps {
  selectedRoom: RoomData | null;
  onSelectRoom: (room: RoomData | null) => void;
  showPinkAreas: boolean;
  showWalls: boolean;
  showWindows: boolean;
  showDoors: boolean;
  showKitchenAppliances: boolean;
  showBathAppliances: boolean;
  showDimensions: boolean;
  showRoomLabels: boolean;
  /** The electrical and mechanical sheets, where the plan has them. */
  showElectrical?: boolean;
  showMechanical?: boolean;
  /** What the drawing's CAD layers hold that the plan has no other place for: beams, columns, drains. */
  showStructure?: boolean;
  /** Lines to place items by, and whether a dragged piece snaps to them. */
  guides?: Guide[];
  showGuides?: boolean;
  snapToGuides?: boolean;
  selectedGuideId?: string | null;
  onSelectGuide?: (id: string | null) => void;
  onChangeGuide?: (guide: Guide) => void;
  onRemoveGuide?: (id: string) => void;
  /**
   * Laying a guide: a press and drag on the plan draws one from end to end,
   * and a click without a drag asks for one through that point (`to` null).
   */
  drawingGuide?: boolean;
  onDrawGuide?: (from: Point2D, to: Point2D | null) => void;
  showGrid: boolean;
  measureMode: boolean;
  onMeasureResult?: (distanceMeters: number | null) => void;
  zoom: number;
  pan: { x: number; y: number };
  onPanChange: (pan: { x: number; y: number }) => void;
  onZoomChange: (zoom: number) => void;
  /** What the plan reads of the items: them, which are chosen, and what is done to them. */
  registry: PlanRegistry;
  showItems: boolean;
  /** Looked at only, as the published viewer shows it: items cannot be dragged or turned. */
  readOnly?: boolean;
  /** What the terrace edge is made of, which is how it is drawn. */
  balustrade: Balustrade;
  /** While the walls are being edited: what the wall layer needs. Items and guides are held still meanwhile. */
  wallEditing?: Omit<React.ComponentProps<typeof WallEditLayer>, 'toSvgX' | 'toSvgY' | 'zoom' | 'toPlan'> | null;
}

export const FloorPlanSVG: React.FC<FloorPlanSVGProps> = ({
  selectedRoom,
  onSelectRoom,
  showPinkAreas,
  showWalls,
  showWindows,
  showDoors,
  showKitchenAppliances,
  showBathAppliances,
  showDimensions,
  showRoomLabels,
  showElectrical = false,
  showMechanical = false,
  showStructure = true,
  guides = [],
  showGuides = true,
  snapToGuides = true,
  selectedGuideId = null,
  onSelectGuide,
  onChangeGuide,
  onRemoveGuide,
  drawingGuide = false,
  onDrawGuide,
  showGrid,
  measureMode,
  onMeasureResult,
  zoom,
  pan,
  onPanChange,
  onZoomChange,
  registry,
  showItems,
  balustrade,
  wallEditing = null,
  readOnly = false,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredRoom, setHoveredRoom] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  // The guides a piece being dragged is snapped onto, shown as it happens.
  const [snappedGuides, setSnappedGuides] = useState<string[]>([]);

  const dragStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const hasDraggedRef = useRef(false);

  // Tape measure state
  const [measurePoints, setMeasurePoints] = useState<Point2D[]>([]);
  const [currentMousePoint, setCurrentMousePoint] = useState<Point2D | null>(null);

  // SVG coordinate transformation; the scale is shared with the items
  // symbols so both are drawn at the same size.
  const offsetX = PLAN_OFFSET.x;
  const offsetY = PLAN_OFFSET.y;

  const toSvgX = (mX: number) => mX * METERS_TO_SVG + offsetX;
  const toSvgY = (mY: number) => mY * METERS_TO_SVG + offsetY;

  const fromSvgToMeters = (svgX: number, svgY: number): Point2D => {
    return {
      x: Number(((svgX - offsetX) / METERS_TO_SVG).toFixed(3)),
      y: Number(((svgY - offsetY) / METERS_TO_SVG).toFixed(3)),
    };
  };

  const clientToPlan = (clientX: number, clientY: number): Point2D | null => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const { zoom: z, pan: p } = viewRef.current;

    // Invert pan and zoom
    return fromSvgToMeters((clientX - rect.left - p.x) / z, (clientY - rect.top - p.y) / z);
  };

  const getSvgCoordinates = (e: React.MouseEvent<SVGSVGElement>): Point2D | null => clientToPlan(e.clientX, e.clientY);

  // A guide being drawn, from where the press was to where the pointer is.
  const [guideDraft, setGuideDraft] = useState<{ from: Point2D; to: Point2D } | null>(null);
  const endGuideDraw = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (drawingGuide) return undefined;
    endGuideDraw.current?.();
    return undefined;
  }, [drawingGuide]);
  useEffect(() => () => endGuideDraw.current?.(), []);

  // Taken before anything on the plan sees the press, so a guide can be
  // drawn over items and other guides as well as over the bare plan.
  const beginGuideDraw = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawingGuide || e.button !== 0 || pinch.active()) return;
    e.stopPropagation();
    e.preventDefault();
    // To the centimetre, or with Alt to the millimetre.
    const onGrid = (point: Point2D | null, fine: boolean): Point2D | null => {
      if (!point) return null;
      const step = fine ? 0.001 : 0.01;
      return { x: Number((Math.round(point.x / step) * step).toFixed(3)), y: Number((Math.round(point.y / step) * step).toFixed(3)) };
    };
    const from = onGrid(clientToPlan(e.clientX, e.clientY), e.altKey);
    if (!from) return;
    const pointerId = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    let to = from;
    let dragged = false;
    setGuideDraft({ from, to });

    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) dragged = true;
      let point = onGrid(clientToPlan(event.clientX, event.clientY), event.altKey);
      if (!point) return;
      // Shift holds it to 15° steps, as it does a turn.
      if (event.shiftKey) {
        const length = Math.hypot(point.x - from.x, point.y - from.y);
        const step = Math.PI / 12;
        const a = Math.round(Math.atan2(point.y - from.y, point.x - from.x) / step) * step;
        point = { x: Number((from.x + Math.cos(a) * length).toFixed(3)), y: Number((from.y + Math.sin(a) * length).toFixed(3)) };
      }
      to = point;
      setGuideDraft({ from, to });
    };
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      detach();
      onDrawGuide?.(from, dragged ? to : null);
    };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', detach);
      endGuideDraw.current = null;
      setGuideDraft(null);
    };
    endGuideDraw.current = detach;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', detach);
  };

  // Drag anywhere to pan handler
  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    // The guide being drawn has the press.
    if (drawingGuide) return;
    if (measureMode && e.button === 0) {
      const pt = getSvgCoordinates(e);
      if (pt) {
        if (measurePoints.length === 0 || measurePoints.length === 2) {
          setMeasurePoints([pt]);
          if (onMeasureResult) onMeasureResult(null);
        } else if (measurePoints.length === 1) {
          const p1 = measurePoints[0];
          const dist = Math.sqrt((pt.x - p1.x) ** 2 + (pt.y - p1.y) ** 2);
          setMeasurePoints([p1, pt]);
          if (onMeasureResult) onMeasureResult(Number(dist.toFixed(3)));
        }
      }
      return;
    }

    // Items and guides stop this event from bubbling, so reaching here
    // means the press landed on empty plan: drop the selection.
    if (registry.selectedId) registry.select(null);
    if (selectedGuideId) onSelectGuide?.(null);

    // Enable panning on left click, middle click, or right click
    if (e.button === 0 || e.button === 1 || e.button === 2) {
      setIsPanning(true);
      hasDraggedRef.current = false;
      dragStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  /**
   * The view as last set, which runs ahead of the props between renders.
   *
   * A pinch or a touchpad scroll delivers several events per frame. Each has
   * to build on the one before it; working from the props instead, every
   * event but the last is overwritten and a pinch barely zooms.
   */
  const viewRef = useRef({ zoom, pan });
  viewRef.current = { zoom, pan };

  const setView = (next: { zoom: number; pan: { x: number; y: number } }) => {
    viewRef.current = next;
    onZoomChange(next.zoom);
    onPanChange(next.pan);
  };

  /**
   * Zooms by `factor` and carries the point that was under `from` to
   * `focus`, so whatever is under the fingers stays under them. The drawing
   * is laid out as translate(pan) scale(zoom), so that means scaling the
   * point's offset from the pan by the factor the zoom grew.
   */
  const zoomAbout = (factor: number, focus: Point, from: Point) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;

    const { zoom: current, pan: at } = viewRef.current;
    const next = Math.max(MIN_PLAN_ZOOM, Math.min(MAX_PLAN_ZOOM, current * factor));
    const applied = next / current;
    // At a limit the fingers can still drag the plan along.
    if (applied === 1 && focus.x === from.x && focus.y === from.y) return;

    const fx = from.x - rect.left;
    const fy = from.y - rect.top;
    setView({
      zoom: next,
      pan: {
        x: focus.x - rect.left - applied * (fx - at.x),
        y: focus.y - rect.top - applied * (fy - at.y),
      },
    });
  };

  const pinch = usePinchZoom(containerRef, {
    onZoom: zoomAbout,
    // A pinch is not a pan; drop whatever the first finger had started.
    onStart: () => setIsPanning(false),
  });

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (pinch.active()) return;
    if (isPanning) {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;

      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        hasDraggedRef.current = true;
      }

      onPanChange({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy,
      });
    } else if (measureMode) {
      const pt = getSvgCoordinates(e);
      if (pt) setCurrentMousePoint(pt);
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  // Smooth wheel scrolling & touchpad two-finger pan. A pinch reaches the
  // page as ctrl+wheel, and usePinchZoom has already taken that.
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) return;
    const view = viewRef.current;
    setView({ ...view, pan: { x: view.pan.x - e.deltaX, y: view.pan.y - e.deltaY } });
  };

  // Convert polygon vertices to SVG path string
  const polygonToPath = (pts: Point2D[]) => {
    return pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.x)} ${toSvgY(p.y)}`)
      .join(' ') + ' Z';
  };

  // Measure calculation
  const measureDistance =
    measurePoints.length === 2
      ? Math.sqrt(
          (measurePoints[1].x - measurePoints[0].x) ** 2 +
          (measurePoints[1].y - measurePoints[0].y) ** 2
        )
      : measurePoints.length === 1 && currentMousePoint
      ? Math.sqrt(
          (currentMousePoint.x - measurePoints[0].x) ** 2 +
          (currentMousePoint.y - measurePoints[0].y) ** 2
        )
      : 0;

  // On-screen pan helpers
  const panStep = (dx: number, dy: number) => {
    onPanChange({ x: pan.x + dx, y: pan.y + dy });
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      // Without this the browser keeps the touch gestures for itself and the
      // pointer events never arrive.
      style={{ touchAction: 'none' }}
      className="relative w-full h-full overflow-hidden bg-slate-950 select-none"
    >
      {/* On-screen Floating Pan Navigation Compass & Scroll Controls */}
      <div className="absolute bottom-6 right-6 z-20 flex flex-col items-center gap-1 bg-slate-900/90 backdrop-blur-md p-2 rounded-xl border border-slate-800 shadow-2xl text-slate-300">
        <button
          onClick={() => panStep(0, 60)}
          className="p-1 rounded hover:bg-slate-800 hover:text-white transition-colors"
          title="Pan Up"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-1">
          <button
            onClick={() => panStep(60, 0)}
            className="p-1 rounded hover:bg-slate-800 hover:text-white transition-colors"
            title="Pan Left"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => onPanChange({ x: 40, y: 30 })}
            className="p-1 rounded text-slate-400 hover:bg-slate-800 hover:text-white transition-colors text-[10px] font-mono"
            title="Center Plan"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => panStep(-60, 0)}
            className="p-1 rounded hover:bg-slate-800 hover:text-white transition-colors"
            title="Pan Right"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <button
          onClick={() => panStep(0, -60)}
          className="p-1 rounded hover:bg-slate-800 hover:text-white transition-colors"
          title="Pan Down"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        <div className="text-[9px] font-mono text-slate-500 mt-1 text-center leading-tight">
          DRAG TO PAN
          <br />
          PINCH TO ZOOM
        </div>
      </div>

      <svg
        ref={svgRef}
        className={`w-full h-full ${
          measureMode || drawingGuide
            ? 'cursor-crosshair'
            : isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
        }`}
        onPointerDownCapture={beginGuideDraw}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setIsPanning(false);
          setCurrentMousePoint(null);
        }}
      >
        <defs>
          {/* Architectural concrete wall hatching */}
          <pattern id="wallPattern" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="12" stroke="#1e293b" strokeWidth="2.5" />
            <line x1="6" y1="0" x2="6" y2="12" stroke="#334155" strokeWidth="1" strokeDasharray="2,2" />
          </pattern>

          {/* Grid pattern */}
          <pattern id="subGrid" width={METERS_TO_SVG * 0.5} height={METERS_TO_SVG * 0.5} patternUnits="userSpaceOnUse">
            <path d={`M ${METERS_TO_SVG * 0.5} 0 L 0 0 0 ${METERS_TO_SVG * 0.5}`} fill="none" stroke="#1e293b" strokeWidth="0.5" strokeOpacity="0.4" />
          </pattern>
          <pattern id="mainGrid" width={METERS_TO_SVG} height={METERS_TO_SVG} patternUnits="userSpaceOnUse">
            <rect width={METERS_TO_SVG} height={METERS_TO_SVG} fill="url(#subGrid)" />
            <path d={`M ${METERS_TO_SVG} 0 L 0 0 0 ${METERS_TO_SVG}`} fill="none" stroke="#334155" strokeWidth="0.8" strokeOpacity="0.6" />
          </pattern>

          {/* Frost ceramic tile pattern for balcony */}
          <pattern id="balconyTile" width="18" height="18" patternUnits="userSpaceOnUse">
            <rect width="18" height="18" fill="#f5f3ee" fillOpacity="0.25" stroke="#b8b3a8" strokeWidth="0.5" strokeOpacity="0.3" />
          </pattern>
        </defs>

        <g id="plan-viewport" transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* 1. CAD Background Grid */}
          {showGrid && (
            <rect
              x="-600"
              y="-400"
              width="2400"
              height="1800"
              fill="url(#mainGrid)"
            />
          )}

          {/* 2. Room Areas (Light Muddy Grey/White Fills) */}
          {showPinkAreas && (
            <g id="layer-room-areas">
              {APARTMENT_DATA.rooms.map((room) => {
                const isSelected = selectedRoom?.id === room.id;
                const isHovered = hoveredRoom === room.id;
                const pathStr = polygonToPath(room.polygon);

                return (
                  <g key={room.id} className="cursor-pointer">
                    <path
                      d={pathStr}
                      fill={room.color || '#dedbd2'}
                      fillOpacity={isSelected ? 0.65 : isHovered ? 0.52 : 0.38}
                      stroke={isSelected ? '#ffffff' : isHovered ? '#d6d3c9' : '#a8a398'}
                      strokeWidth={isSelected ? 2.5 : 1.2}
                      strokeDasharray={isSelected ? 'none' : '4,2'}
                      className="transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        // Only select room if user didn't perform a pan drag
                        if (!hasDraggedRef.current) {
                          onSelectRoom(isSelected ? null : room);
                        }
                      }}
                      onMouseEnter={() => setHoveredRoom(room.id)}
                      onMouseLeave={() => setHoveredRoom(null)}
                    />
                    {/* Balcony subtle tile lines */}
                    {room.id === BALCONY_ROOM_ID && (
                      <path d={pathStr} fill="url(#balconyTile)" pointerEvents="none" />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* 3. Structural Solid Black Walls & Pillars (matching image blocks) */}
          {showWalls && (
            <g id="layer-structural-walls">
              {/* Terrace edge, from the plan's parapet segments, so planters
                  snapped onto it sit on it here as they do in 3D. Styled as
                  what it is made of. */}
              <g id="layer-terrace-edge">
                {parapetSegments().map((segment) => {
                  const style = TERRACE_EDGE_STYLE[balustrade.kind];
                  const [a, b] = joinedEnds(segment);
                  const points = wallFootprint(a, b, segment.thickness)
                    .map((point) => `${toSvgX(point.x)},${toSvgY(point.y)}`)
                    .join(' ');
                  return (
                    <g key={segment.id} data-balustrade={balustrade.kind}>
                      <title>{`Terrace edge: ${describeBalustrade(balustrade)}`}</title>
                      <polygon
                        points={points}
                        fill={style.fill}
                        fillOpacity={style.fillOpacity}
                        stroke={style.stroke}
                        strokeWidth="1.2"
                      />
                      {style.rail && (
                        <line
                          x1={toSvgX(a.x)}
                          y1={toSvgY(a.y)}
                          x2={toSvgX(b.x)}
                          y2={toSvgY(b.y)}
                          stroke={style.rail.stroke}
                          strokeWidth={style.rail.width}
                          strokeDasharray={style.rail.dash}
                        />
                      )}
                    </g>
                  );
                })}
              </g>

              {/* The walls as the drawing outlines them. */}
              <DerivedWalls toSvgX={toSvgX} toSvgY={toSvgY} />
            </g>
          )}

          {/* 4. Windows, with both wall faces */}
          {showWindows && <DerivedWindows toSvgX={toSvgX} toSvgY={toSvgY} />}

          {/* 5. Doors, swinging the way the drawing shows them */}
          {showDoors && <DerivedDoors toSvgX={toSvgX} toSvgY={toSvgY} />}

          {/* 6. Kitchen and bathroom fixtures, as their footprints */}
          {(showKitchenAppliances || showBathAppliances) && (
            <DerivedFixtures
              toSvgX={toSvgX}
              toSvgY={toSvgY}
              kitchen={showKitchenAppliances}
              bathroom={showBathAppliances}
              // A click on a fixture runs its part's action, unless the plan's presses are taken by something else.
              press={
                readOnly || measureMode || drawingGuide || wallEditing
                  ? undefined
                  : (run) => {
                      // Not at the end of a drag that panned the plan.
                      if (!hasDraggedRef.current) run();
                    }
              }
            />
          )}

          {/* 8. Room Labels & Floor Type Stamps */}
          {showRoomLabels && (
            <g id="layer-room-labels" className="pointer-events-none">
              {/* Individual Room Labels */}
              {APARTMENT_DATA.rooms.map((room) => {
                const posX = toSvgX(room.labelPosition.x);
                const posY = toSvgY(room.labelPosition.y);

                return (
                  <g key={`label-${room.id}`} transform={`translate(${posX}, ${posY})`}>
                    {/* Room Number */}
                    <text
                      x="0"
                      y="-12"
                      fill="#f8fafc"
                      fontSize="14"
                      fontWeight="800"
                      fontFamily="system-ui, sans-serif"
                      textAnchor="middle"
                    >
                      {room.code}
                    </text>
                    {/* Hungarian Room Name */}
                    <text
                      x="0"
                      y="4"
                      fill="#e2e8f0"
                      fontSize="13"
                      fontWeight="700"
                      fontFamily="system-ui, sans-serif"
                      textAnchor="middle"
                    >
                      {room.name}
                    </text>
                    {/* Floor Material Finish */}
                    <text
                      x="0"
                      y="18"
                      fill="#94a3b8"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="monospace"
                      textAnchor="middle"
                    >
                      {room.floorFinish}
                    </text>
                    {/* Area badge if specified */}
                    {room.statedArea && (
                      <text
                        x="0"
                        y="30"
                        fill="#d6d3c9"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        {room.statedArea.toFixed(2).replace('.', ',')} m²
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* 9. Blueprint Red Dimension Strings */}
          {showDimensions && (
            <g id="layer-dimensions" className="pointer-events-none">
              {APARTMENT_DATA.dimensions.map((dim) => {
                const x1 = toSvgX(dim.p1.x);
                const y1 = toSvgY(dim.p1.y);
                const x2 = toSvgX(dim.p2.x);
                const y2 = toSvgY(dim.p2.y);

                // Offset for leader lines
                const off = dim.offset * METERS_TO_SVG;
                const isHoriz = dim.orientation === 'horizontal';

                const lx1 = isHoriz ? x1 : x1 + off;
                const ly1 = isHoriz ? y1 + off : y1;
                const lx2 = isHoriz ? x2 : x2 + off;
                const ly2 = isHoriz ? y2 + off : y2;

                const midX = (lx1 + lx2) / 2;
                const midY = (ly1 + ly2) / 2;

                return (
                  <g key={dim.id}>
                    {/* Extension leader lines */}
                    {Math.abs(off) > 2 && (
                      <>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={lx1}
                          y2={ly1}
                          stroke="#ef4444"
                          strokeWidth="0.8"
                          strokeOpacity="0.65"
                          strokeDasharray="2,2"
                        />
                        <line
                          x1={x2}
                          y1={y2}
                          x2={lx2}
                          y2={ly2}
                          stroke="#ef4444"
                          strokeWidth="0.8"
                          strokeOpacity="0.65"
                          strokeDasharray="2,2"
                        />
                      </>
                    )}

                    {/* Main Dimension Line */}
                    <line
                      x1={lx1}
                      y1={ly1}
                      x2={lx2}
                      y2={ly2}
                      stroke="#ef4444"
                      strokeWidth="1.2"
                    />

                    {/* 45° Architectural Slash Tick Marks at endpoints */}
                    <line
                      x1={lx1 - 3}
                      y1={ly1 + 3}
                      x2={lx1 + 3}
                      y2={ly1 - 3}
                      stroke="#ef4444"
                      strokeWidth="1.6"
                    />
                    <line
                      x1={lx2 - 3}
                      y1={ly2 + 3}
                      x2={lx2 + 3}
                      y2={ly2 - 3}
                      stroke="#ef4444"
                      strokeWidth="1.6"
                    />

                    {/* Numeric Dimension Value Tag */}
                    <rect
                      x={midX - (dim.formattedValue.length * 4.5 + 4)}
                      y={midY - 8}
                      width={dim.formattedValue.length * 9 + 8}
                      height="15"
                      fill="#0f172a"
                      fillOpacity="0.85"
                      rx="2"
                    />
                    <text
                      x={midX}
                      y={midY + 3.5}
                      fill="#ef4444"
                      fontSize="10"
                      fontWeight="800"
                      fontFamily="monospace"
                      textAnchor="middle"
                    >
                      {dim.formattedValue}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Guides, under the items so a piece on a guide stays easy to grab */}
          {showGuides && guides.length > 0 && (
            <GuideLayer
              guides={guides}
              selectedId={selectedGuideId}
              activeIds={snappedGuides}
              onSelect={(id) => onSelectGuide?.(id)}
              onChange={(guide) => onChangeGuide?.(guide)}
              onRemove={(id) => onRemoveGuide?.(id)}
              toSvgX={toSvgX}
              toSvgY={toSvgY}
              zoom={zoom}
              locked={readOnly || measureMode || drawingGuide || Boolean(wallEditing)}
            />
          )}

          {/* 10. Items: proportionate, draggable, rotatable */}
          {showItems && (
            <ItemLayer
              items={registry.items}
              selectedId={registry.selectedId}
              selectedIds={registry.selectedIds}
              onSelect={registry.select}
              onMove={registry.move}
              onSetRotation={registry.setRotation}
              onRotate={registry.rotate}
              onRemove={registry.remove}
              guides={showGuides ? guides : []}
              snapToGuides={snapToGuides}
              onGuideSnap={(ids) => setSnappedGuides((current) => (current.join() === ids.join() ? current : ids))}
              toSvgX={toSvgX}
              toSvgY={toSvgY}
              zoom={zoom}
              pan={pan}
              locked={readOnly || measureMode || drawingGuide || Boolean(wallEditing)}
            />
          )}

          {/* The trades' sheets, over the items so a socket behind a sofa still shows */}
          {showElectrical && <ServiceLayer kind="electrical" toSvgX={toSvgX} toSvgY={toSvgY} />}
          {showMechanical && <ServiceLayer kind="mechanical" toSvgX={toSvgX} toSvgY={toSvgY} />}
          {showStructure && <StructureLayer toSvgX={toSvgX} toSvgY={toSvgY} scale={METERS_TO_SVG} />}

          {/* The walls, to change, over everything while that is what is being done */}
          {wallEditing && (
            <WallEditLayer
              {...wallEditing}
              toSvgX={toSvgX}
              toSvgY={toSvgY}
              zoom={zoom}
              toPlan={(clientX, clientY) => clientToPlan(clientX, clientY) ?? {x: 0, y: 0}}
            />
          )}

          {/* The guide being drawn, with its length and direction */}
          {guideDraft && (
            <g id="guide-draft" pointerEvents="none">
              <line
                x1={toSvgX(guideDraft.from.x)}
                y1={toSvgY(guideDraft.from.y)}
                x2={toSvgX(guideDraft.to.x)}
                y2={toSvgY(guideDraft.to.y)}
                stroke={GUIDE_COLOUR}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
              {[guideDraft.from, guideDraft.to].map((point, i) => (
                <rect
                  key={i}
                  x={toSvgX(point.x) - 5 / zoom}
                  y={toSvgY(point.y) - 5 / zoom}
                  width={10 / zoom}
                  height={10 / zoom}
                  rx={2 / zoom}
                  fill={GUIDE_COLOUR}
                />
              ))}
              <g transform={`translate(${toSvgX(guideDraft.to.x) + 14 / zoom}, ${toSvgY(guideDraft.to.y) + 18 / zoom}) scale(${1 / zoom})`}>
                <rect x={0} y={-11} width={104} height={16} rx={3} fill="#0f172a" fillOpacity={0.9} stroke={GUIDE_COLOUR} strokeWidth={0.8} />
                <text x={6} y={1} fontSize={11} fontFamily="ui-monospace, monospace" fill={GUIDE_COLOUR}>
                  {`${Math.hypot(guideDraft.to.x - guideDraft.from.x, guideDraft.to.y - guideDraft.from.y).toFixed(2).replace('.', ',')} m · ${(
                    ((((Math.atan2(guideDraft.to.y - guideDraft.from.y, guideDraft.to.x - guideDraft.from.x) * 180) / Math.PI) % 360) + 360) %
                    360
                  ).toFixed(0)}°`}
                </text>
              </g>
            </g>
          )}

          {/* 11. Interactive Tape Measure Overlay */}
          {measureMode && (
            <g id="layer-tape-measure">
              {measurePoints.map((pt, idx) => (
                <circle
                  key={`measure-pt-${idx}`}
                  cx={toSvgX(pt.x)}
                  cy={toSvgY(pt.y)}
                  r="5"
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              ))}

              {measurePoints.length === 1 && currentMousePoint && (
                <>
                  <line
                    x1={toSvgX(measurePoints[0].x)}
                    y1={toSvgY(measurePoints[0].y)}
                    x2={toSvgX(currentMousePoint.x)}
                    y2={toSvgY(currentMousePoint.y)}
                    stroke="#38bdf8"
                    strokeWidth="2"
                    strokeDasharray="4,4"
                  />
                  <rect
                    x={(toSvgX(measurePoints[0].x) + toSvgX(currentMousePoint.x)) / 2 - 35}
                    y={(toSvgY(measurePoints[0].y) + toSvgY(currentMousePoint.y)) / 2 - 12}
                    width="70"
                    height="20"
                    rx="3"
                    fill="#0369a1"
                  />
                  <text
                    x={(toSvgX(measurePoints[0].x) + toSvgX(currentMousePoint.x)) / 2}
                    y={(toSvgY(measurePoints[0].y) + toSvgY(currentMousePoint.y)) / 2 + 2}
                    fill="#ffffff"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    {measureDistance.toFixed(2)} m
                  </text>
                </>
              )}

              {measurePoints.length === 2 && (
                <>
                  <line
                    x1={toSvgX(measurePoints[0].x)}
                    y1={toSvgY(measurePoints[0].y)}
                    x2={toSvgX(measurePoints[1].x)}
                    y2={toSvgY(measurePoints[1].y)}
                    stroke="#0284c7"
                    strokeWidth="2.5"
                  />
                  <rect
                    x={(toSvgX(measurePoints[0].x) + toSvgX(measurePoints[1].x)) / 2 - 40}
                    y={(toSvgY(measurePoints[0].y) + toSvgY(measurePoints[1].y)) / 2 - 12}
                    width="80"
                    height="20"
                    rx="3"
                    fill="#0284c7"
                  />
                  <text
                    x={(toSvgX(measurePoints[0].x) + toSvgX(measurePoints[1].x)) / 2}
                    y={(toSvgY(measurePoints[0].y) + toSvgY(measurePoints[1].y)) / 2 + 2}
                    fill="#ffffff"
                    fontSize="800"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    {measureDistance.toFixed(3)} m
                  </text>
                </>
              )}
            </g>
          )}

          {/* 11. Scale Bar in lower-left */}
          <g transform={`translate(${toSvgX(-1.20)}, ${toSvgY(7.20)})`} className="pointer-events-none">
            <line x1="0" y1="0" x2={METERS_TO_SVG * 3} y2="0" stroke="#94a3b8" strokeWidth="3" />
            <line x1="0" y1="-5" x2="0" y2="5" stroke="#94a3b8" strokeWidth="2" />
            <line x1={METERS_TO_SVG * 1} y1="-3" x2={METERS_TO_SVG * 1} y2="3" stroke="#94a3b8" strokeWidth="1.5" />
            <line x1={METERS_TO_SVG * 2} y1="-3" x2={METERS_TO_SVG * 2} y2="3" stroke="#94a3b8" strokeWidth="1.5" />
            <line x1={METERS_TO_SVG * 3} y1="-5" x2={METERS_TO_SVG * 3} y2="5" stroke="#94a3b8" strokeWidth="2" />
            <text x="0" y="16" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle">0</text>
            <text x={METERS_TO_SVG * 1} y="16" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle">1m</text>
            <text x={METERS_TO_SVG * 2} y="16" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle">2m</text>
            <text x={METERS_TO_SVG * 3} y="16" fill="#94a3b8" fontSize="9" fontFamily="monospace" textAnchor="middle">3m</text>
          </g>
        </g>
      </svg>
    </div>
  );
};
