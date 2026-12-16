/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Rotatable axonometric of the whole flat, and the source of the dollhouse
 * render.
 *
 * A three.js scene seen through an orthographic camera, built from the plan
 * (buildModelScene.ts) so walls, fixtures and items all appear and stay in
 * step with the 2D view. A depth buffer draws it, and a clipping plane makes
 * the cut, so pieces stand where they really are at every angle and every
 * cut; and each piece can be the 3D model made from its photo.
 *
 * The turn and tilt mean what they always have: the viewer stands at the
 * turn's compass bearing, south at 0°, and looks down at the tilt.
 *
 * "Move items" holds the camera still and lets the pieces be dragged across
 * the floor instead. A drag moves the piece's objects here for as long as it
 * lasts, and is handed to the shared items on release, so the plan and the
 * walkthrough follow and the scene is not rebuilt at every step.
 */

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {Hand, Loader2, Move, RotateCcw, RotateCw, Sparkles, ZoomIn, ZoomOut} from 'lucide-react';
import {attachmentChain} from '../data/attachments';
import {tallestCeiling} from '../data/ceilings';
import {APARTMENT_DATA} from '../data/floorplanData';
import {ITEM_DISPLAYS, useItemDisplay} from './hooks/useItemDisplay';
import {carriesAssembly} from './hooks/useItems';
import {useWorkspaceScene} from './workspace/extensions';
import {Point, usePinchZoom} from './hooks/usePinchZoom';
import {buildModelScene, ModelSceneResult} from '../three/buildModelScene';
import {CeilingHeights} from '../types/ceilings';
import {RoomFlooring} from '../types/flooring';
import {FloorPlanModel, RoomData} from '../types/floorplan';
import {Item} from '../types/items';
import {Balustrade} from '../types/terrace';

interface IsometricViewProps {
  selectedRoom: RoomData | null;
  onSelectRoom: (room: RoomData | null) => void;
  showWalls: boolean;
  showAppliances: boolean;
  showRoomLabels: boolean;
  items: Item[];
  flooringByRoom: Record<string, RoomFlooring>;
  balustrade: Balustrade;
  ceilings: CeilingHeights;
  /** The plan drawn, read from APARTMENT_DATA; a new one, its walls changed, rebuilds the scene. */
  plan?: FloorPlanModel;
  /** The view as a PNG for the dollhouse render, without what stands above the cut. */
  /** The view handed over for a dollhouse render: its picture, its turn and tilt, and the height its walls are cut at. */
  onRenderDollhouse?: (reference: string | null, azimuth: number, elevation: number, cut: number) => void;
  rendering?: boolean;
  /** The piece chosen anywhere in the workspace, outlined here. */
  selectedItemId?: string | null;
  onSelectItem?: (id: string | null) => void;
  /** Where a piece dragged here was let go, on the plan; without it the view cannot move pieces. */
  onMoveItem?: (id: string, position: {x: number; y: number}) => void;
  onRotateItem?: (id: string, degrees: number) => void;
  /** Where a media file is, outside the desktop app: the published viewer's own folder (src/viewer). */
  mediaUrl?: (file: string) => string;
}

/** One press on a piece in "Move items": what it carries and where each started. */
interface ItemDrag {
  mode: 'item';
  id: string;
  /** The level plane through the point first grabbed, which the pointer slides across. */
  plane: THREE.Plane;
  grab: THREE.Vector3;
  objects: {object: THREE.Object3D; x: number; z: number}[];
  from: {x: number; y: number};
  offset: {x: number; z: number};
  /** The scene the drag began in, to tell whether the move rebuilt it. */
  model: ModelSceneResult;
  startX: number;
  startY: number;
}

/** How far one press of a turn button turns the chosen piece. */
const TURN_STEP = 15;

/** Below about 10° the plan collapses; above 85° it is just the 2D view. */
const MIN_ELEVATION = 12;
const MAX_ELEVATION = 84;

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 6;
const DEFAULT_AZIMUTH = 45;
const DEFAULT_ELEVATION = 32;
/** Breathing room around the model, as a share of its own size. */
const MARGIN = 0.08;
/** A press that moves less than this is a click, choosing a room, not a drag. */
const CLICK_SLOP = 4;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The camera's axes for a turn and tilt: towards the viewer, to their right, and up the screen. */
function axesFor(azimuth: number, elevation: number) {
  const az = radians(azimuth);
  const el = radians(elevation);
  const back = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = new THREE.Vector3().crossVectors(back, right).normalize();
  return {back, right, up};
}

export const IsometricView: React.FC<IsometricViewProps> = ({
  selectedRoom,
  onSelectRoom,
  showWalls,
  showAppliances,
  showRoomLabels,
  items,
  flooringByRoom,
  balustrade,
  ceilings,
  plan,
  onRenderDollhouse,
  rendering = false,
  selectedItemId = null,
  onSelectItem,
  onMoveItem,
  onRotateItem,
  mediaUrl: mediaUrlOf,
}) => {
  // The camera held still, and the pointer moving the pieces instead.
  const [arranging, setArranging] = useState(false);
  const [overItem, setOverItem] = useState(false);
  // Kept as which cut rather than a height, so "Full" follows the ceiling.
  const [cut, setCut] = useState<'sill' | 'standard' | 'full'>('standard');
  // Photo blocks, shapes or 3D models: shared with the walkthrough.
  const [display, setDisplay] = useItemDisplay();
  const fullHeight = tallestCeiling(ceilings);
  const cutHeight = cut === 'sill' ? 0.4 : cut === 'standard' ? 1.4 : fullHeight;
  const [azimuth, setAzimuth] = useState(DEFAULT_AZIMUTH);
  const [elevation, setElevation] = useState(DEFAULT_ELEVATION);
  /**
   * Zoom, and the pan as an offset from the fitted centre in fractions of the
   * visible extent. Kept in one state because zooming about a point moves
   * both, and a pinch sends several events a frame: a single pure update per
   * event is what lets them build on one another.
   */
  const [camera, setCamera] = useState({zoom: 1, pan: {x: 0, y: 0}});

  const hostRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef(new Map<string, HTMLDivElement>());
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.OrthographicCamera;
    model: ModelSceneResult | null;
  } | null>(null);
  const frame = useRef(0);
  const view = useRef({azimuth, elevation, zoom: camera.zoom, pan: camera.pan, cutHeight, frozen: false});
  view.current = {azimuth, elevation, zoom: camera.zoom, pan: camera.pan, cutHeight, frozen: arranging && Boolean(onMoveItem)};
  const dragRef = useRef<{mode: 'orbit' | 'pan'; x: number; y: number; startX: number; startY: number} | ItemDrag | null>(null);
  /** The chosen piece's outline, and the box it is drawn round. */
  const outline = useRef<{box: THREE.Box3; helper: THREE.Box3Helper} | null>(null);
  const selected = useRef(selectedItemId);
  selected.current = selectedItemId;

  const desktop = typeof window !== 'undefined' ? window.desktop?.items : undefined;
  // Kept the same object while the source is, as the model is rebuilt when it changes.
  const bridge = useMemo(() => (mediaUrlOf ? {mediaUrl: mediaUrlOf} : desktop), [mediaUrlOf, desktop]);
  const floorByRoom = useMemo(() => {
    const urls: Record<string, string> = {};
    for (const entry of Object.values(flooringByRoom)) {
      if (entry.imageFile && bridge) urls[entry.roomId] = bridge.mediaUrl(entry.imageFile);
    }
    return urls;
  }, [flooringByRoom, bridge]);

  /** Fits the camera round the model for the current turn, tilt, zoom and pan, and draws. */
  const draw = useCallback(() => {
    const state = three.current;
    const host = hostRef.current;
    if (!state || !host) return;
    const {azimuth: az, elevation: el, zoom, pan, cutHeight: cutAt} = view.current;
    const {back, right, up} = axesFor(az, el);
    const box = APARTMENT_DATA.boundingBox;
    const target = new THREE.Vector3((box.minX + box.maxX) / 2, 0, (box.minY + box.maxY) / 2);

    // The model's extent across the screen and up it, for framing.
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const x of [box.minX, box.maxX]) {
      for (const z of [box.minY, box.maxY]) {
        for (const y of [0, cutAt + 0.4]) {
          const offset = new THREE.Vector3(x, y, z).sub(target);
          const sx = offset.dot(right);
          const sy = offset.dot(up);
          minX = Math.min(minX, sx);
          maxX = Math.max(maxX, sx);
          minY = Math.min(minY, sy);
          maxY = Math.max(maxY, sy);
        }
      }
    }
    const aspect = host.clientWidth / Math.max(1, host.clientHeight);
    const needed = Math.max((maxX - minX) * (1 + MARGIN * 2), (maxY - minY) * (1 + MARGIN * 2) * aspect, 0.5);
    const boxWidth = needed / zoom;
    const boxHeight = boxWidth / aspect;
    const cx = (minX + maxX) / 2 - pan.x * boxWidth;
    const cy = (minY + maxY) / 2 + pan.y * boxHeight;

    const cam = state.camera;
    cam.position.copy(target).addScaledVector(back, 60);
    cam.up.copy(up);
    cam.lookAt(target);
    cam.left = cx - boxWidth / 2;
    cam.right = cx + boxWidth / 2;
    cam.top = cy + boxHeight / 2;
    cam.bottom = cy - boxHeight / 2;
    cam.updateProjectionMatrix();

    // The outline follows its piece, whose model may have arrived late.
    const ring = outline.current;
    if (ring) {
      const objects = (selected.current && state.model?.pieces.get(selected.current)) || [];
      ring.box.makeEmpty();
      for (const object of objects) ring.box.expandByObject(object);
      ring.helper.visible = !ring.box.isEmpty();
    }
    state.renderer.render(state.scene, cam);

    // Room labels, over the floor at the cut.
    const width = host.clientWidth;
    const height = host.clientHeight;
    for (const room of APARTMENT_DATA.rooms) {
      const label = labelRefs.current.get(room.id);
      if (!label) continue;
      const at = new THREE.Vector3(room.labelPosition.x, cutAt + 0.35, room.labelPosition.y).project(cam);
      label.style.transform = `translate(-50%, -50%) translate(${((at.x + 1) / 2) * width}px, ${((1 - at.y) / 2) * height}px)`;
    }
  }, []);

  /** Draws on the next frame, once, however often asked. */
  const requestDraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  }, [draw]);

  // ---- the renderer, once ------------------------------------------------------------
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    // The drawing buffer is kept so the dollhouse render can read the view back.
    const renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x020617);
    renderer.localClippingEnabled = true;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93a3, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.1);
    sun.position.set(-4, 10, 6);
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    three.current = {renderer, scene, camera: cam, model: null};

    const box = new THREE.Box3();
    const helper = new THREE.Box3Helper(box, 0xa78bfa);
    helper.visible = false;
    // Drawn over what is in front of it, so a piece under a shelf still shows.
    (helper.material as THREE.LineBasicMaterial).depthTest = false;
    helper.renderOrder = 10;
    scene.add(helper);
    outline.current = {box, helper};

    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      renderer.setSize(host.clientWidth, host.clientHeight, false);
      requestDraw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      three.current?.model?.dispose();
      helper.dispose();
      outline.current = null;
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, [requestDraw]);

  // ---- the model, rebuilt when what it shows changes -----------------------------------
  // The app's parts (a fitted kitchen in place of its plain footprints, the doors at their angles).
  const {parts} = useWorkspaceScene();
  useEffect(() => {
    const state = three.current;
    if (!state) return undefined;
    const model = buildModelScene({
      items,
      floorByRoom,
      balustrade,
      ceilings,
      wallHeight: fullHeight,
      cutHeight,
      showWalls,
      showFixtures: showAppliances,
      mediaUrl: bridge?.mediaUrl,
      display,
      parts,
      onChange: requestDraw,
    });
    state.scene.add(model.group);
    state.model = model;
    requestDraw();
    return () => {
      state.scene.remove(model.group);
      model.dispose();
      if (state.model === model) state.model = null;
    };
  }, [items, floorByRoom, balustrade, ceilings, plan, fullHeight, cutHeight, showWalls, showAppliances, bridge, display, parts, requestDraw]);

  // ---- the chosen room, highlighted ---------------------------------------------------
  useEffect(() => {
    const model = three.current?.model;
    if (!model) return;
    for (const [roomId, highlight] of model.highlights) highlight.visible = roomId === selectedRoom?.id;
    requestDraw();
  }, [selectedRoom, items, floorByRoom, balustrade, ceilings, plan, cutHeight, showWalls, showAppliances, display, parts, requestDraw]);

  // Turn, tilt, zoom and pan move the camera only.
  useEffect(() => {
    requestDraw();
  }, [azimuth, elevation, camera, showRoomLabels, selectedItemId, requestDraw]);

  // Moving needs somewhere to send the moves.
  const canArrange = Boolean(onMoveItem);
  const moving = arranging && canArrange;
  useEffect(() => {
    if (!moving) setOverItem(false);
  }, [moving]);

  /**
   * Zooms by `factor` and carries the point that was under `from` to
   * `focus`. The visible box is centred on the model and offset by `pan` in
   * units of its own size, so a point keeps its place in the model when its
   * offset from the pan grows by the factor the box shrank.
   */
  const zoomAbout = useCallback((factor: number, focus: Point, from: Point = focus) => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    // Where each point sits in the box, as a fraction either side of centre.
    const u = (from.x - rect.left) / rect.width - 0.5;
    const v = (from.y - rect.top) / rect.height - 0.5;
    const tu = (focus.x - rect.left) / rect.width - 0.5;
    const tv = (focus.y - rect.top) / rect.height - 0.5;

    setCamera((current) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.zoom * factor));
      const applied = next / current.zoom;
      // At a limit the fingers can still drag the model along.
      if (applied === 1 && tu === u && tv === v) return current;

      const at = current.pan;
      return {zoom: next, pan: {x: tu - applied * (u - at.x), y: tv - applied * (v - at.y)}};
    });
  }, []);

  const pinch = usePinchZoom(hostRef, {
    // A held view stays as it is.
    onZoom: (factor, focus, from) => {
      if (!view.current.frozen) zoomAbout(factor, focus, from);
    },
    // A pinch is not an orbit; drop whatever the first finger had started.
    onStart: () => {
      dragRef.current = null;
    },
  });

  /** A ray from the camera through a point on the screen. */
  const rayAt = (clientX: number, clientY: number): THREE.Raycaster | null => {
    const state = three.current;
    const host = hostRef.current;
    if (!state || !host) return null;
    const rect = host.getBoundingClientRect();
    const pointer = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, state.camera);
    return ray;
  };

  /** The room whose floor is under a point on the screen, or null. */
  const roomAt = (clientX: number, clientY: number): RoomData | null => {
    const floors = three.current?.model?.floors;
    const ray = rayAt(clientX, clientY);
    if (!floors || !ray) return null;
    const hit = ray.intersectObjects(floors, false)[0];
    const roomId = hit?.object.userData.roomId as string | undefined;
    return roomId ? (APARTMENT_DATA.rooms.find((room) => room.id === roomId) ?? null) : null;
  };

  /** The nearest piece under a point on the screen, and where on it, or null. */
  const itemAt = (clientX: number, clientY: number): {id: string; point: THREE.Vector3} | null => {
    const pieces = three.current?.model?.pieces;
    const ray = rayAt(clientX, clientY);
    if (!pieces || !ray) return null;
    const roots = [...pieces.values()].flat().filter((object) => object.visible);
    for (const hit of ray.intersectObjects(roots, true)) {
      let object: THREE.Object3D | null = hit.object;
      while (object && object.userData.itemId === undefined) object = object.parent;
      if (object) return {id: object.userData.itemId as string, point: hit.point};
    }
    return null;
  };

  /** The pieces that travel with one being dragged: what it carries, and its set if it leads one. */
  const carriedWith = (id: string): Set<string> => {
    const source = items.find((item) => item.id === id);
    const ids = new Set([id]);
    if (!source) return ids;
    if (carriesAssembly(items, source)) {
      for (const item of items) if (item.assemblyId === source.assemblyId) ids.add(item.id);
    }
    for (const item of items) {
      if (attachmentChain(item, items).some((host) => ids.has(host.id))) ids.add(item.id);
    }
    return ids;
  };

  /** Starts dragging the piece under the pointer; false when there is none. */
  const beginItemDrag = (event: React.PointerEvent): boolean => {
    const hit = itemAt(event.clientX, event.clientY);
    const source = hit && items.find((item) => item.id === hit.id);
    const pieces = three.current?.model?.pieces;
    if (!hit || !source || !pieces) return false;
    // A plant hides its pot from above, so the plant is where the pot is taken hold of: it carries the pot, and
    // what the pot stands on, a saucer, with the set.
    const mover = source.category === 'plant' && source.attachment?.relation === 'inside' ? (attachmentChain(source, items).at(-1) ?? source) : source;
    const objects = [...carriedWith(mover.id)].flatMap((id) => pieces.get(id) ?? []).map((object) => ({
      object,
      x: object.position.x,
      z: object.position.z,
    }));
    dragRef.current = {
      mode: 'item',
      id: mover.id,
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y),
      grab: hit.point.clone(),
      objects,
      from: {x: mover.placement.x, y: mover.placement.y},
      offset: {x: 0, z: 0},
      model: three.current!.model!,
      startX: event.clientX,
      startY: event.clientY,
    };
    if (source.id !== selectedItemId) onSelectItem?.(source.id);
    return true;
  };

  /** Carries the dragged piece to the point on its plane under the pointer. */
  const dragItem = (drag: ItemDrag, clientX: number, clientY: number) => {
    const ray = rayAt(clientX, clientY);
    const point = ray && ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!point) return;
    // A grazing ray meets the plane far away; a drag that long is a slip.
    const dx = Math.max(-30, Math.min(30, point.x - drag.grab.x));
    const dz = Math.max(-30, Math.min(30, point.z - drag.grab.z));
    drag.offset = {x: dx, z: dz};
    for (const {object, x, z} of drag.objects) object.position.set(x + dx, object.position.y, z + dz);
    requestDraw();
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (moving) {
      // In "Move items" only a left press on a piece does anything; a press on
      // the floor lets the chosen piece go.
      if (event.button !== 0) return;
      if (!beginItemDrag(event)) {
        dragRef.current = null;
        if (selectedItemId) onSelectItem?.(null);
        return;
      }
      try {
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
      } catch {
        /* not essential */
      }
      return;
    }
    // Left drag orbits, right or middle pans — the usual 3D convention.
    dragRef.current = {
      mode: event.button === 0 && !event.shiftKey ? 'orbit' : 'pan',
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    };
    // A capture can be refused — the pointer may already be gone, or handed
    // to a pinch. The drag still works from this element's own handlers, so
    // it is not worth throwing over.
    try {
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
    } catch {
      /* not essential */
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (pinch.active()) return;
    const drag = dragRef.current;
    if (!drag) {
      // What the pointer would pick up, for the cursor.
      if (moving && event.buttons === 0) setOverItem(itemAt(event.clientX, event.clientY) !== null);
      return;
    }
    if (event.buttons === 0) {
      // The button came up outside the window: put the piece back.
      if (drag.mode === 'item') {
        for (const {object, x, z} of drag.objects) object.position.set(x, object.position.y, z);
        requestDraw();
      }
      dragRef.current = null;
      return;
    }
    if (drag.mode === 'item') {
      dragItem(drag, event.clientX, event.clientY);
      return;
    }

    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;

    if (drag.mode === 'orbit') {
      setAzimuth((current) => (((current + dx * 0.4) % 360) + 360) % 360);
      setElevation((current) => Math.max(MIN_ELEVATION, Math.min(MAX_ELEVATION, current - dy * 0.3)));
    } else {
      // Pan is held as a share of the visible box, so the same drag moves the
      // same distance on screen whatever the zoom.
      const rect = (event.currentTarget as Element).getBoundingClientRect();
      setCamera((current) => ({
        ...current,
        pan: {
          x: current.pan.x + dx / Math.max(1, rect.width),
          y: current.pan.y + dy / Math.max(1, rect.height),
        },
      }));
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    const element = event.currentTarget as Element;
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
    if (drag?.mode === 'item') {
      // A drag that hardly moved only chose the piece; a cancelled one puts it back.
      const slipped = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < CLICK_SLOP;
      if (slipped || event.type === 'pointercancel' || !onMoveItem) {
        for (const {object, x, z} of drag.objects) object.position.set(x, object.position.y, z);
        requestDraw();
        return;
      }
      onMoveItem(drag.id, {x: drag.from.x + drag.offset.x, y: drag.from.y + drag.offset.z});
      // A move the items refused (or left where it was) does not rebuild the
      // scene, so the piece is put back by hand.
      requestAnimationFrame(() => {
        if (three.current?.model !== drag.model) return;
        for (const {object, x, z} of drag.objects) object.position.set(x, object.position.y, z);
        requestDraw();
      });
      return;
    }
    // A press that hardly moved is a click: it chooses the room under it, or
    // lets the chosen one go.
    if (drag?.mode === 'orbit' && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < CLICK_SLOP) {
      const room = roomAt(event.clientX, event.clientY);
      onSelectRoom(room && room.id === selectedRoom?.id ? null : room);
    }
  };

  /** The view as a PNG, without the faint pieces above the cut, which an image model would take for glass. */
  const capture = (): string | null => {
    const state = three.current;
    if (!state) return null;
    const ghosts = state.model?.ghosts ?? [];
    for (const ghost of ghosts) ghost.visible = false;
    // Nor the chosen piece's outline, which is the app's, not the room's.
    const was = selected.current;
    selected.current = null;
    try {
      draw();
      return state.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      for (const ghost of ghosts) ghost.visible = true;
      selected.current = was;
      draw();
    }
  };

  const control = 'px-2 py-1 rounded hover:bg-slate-800 hover:text-white transition-colors';
  // A touchscreen's own words for the gestures: a phone or a tablet, where a finger is the only pointer.
  const coarse = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden select-none">
      {/* Controls */}
      <div className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-3 bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-lg border border-slate-800 text-xs text-slate-300 shadow-xl">
        {/* No title: the tab above names the view, and the toolbar needs the room. */}
        <div className="flex items-center gap-1.5">
          <span>Cut:</span>
          {(
            [
              ['sill', 'Sill', 0.4],
              ['standard', 'Standard', 1.4],
              ['full', 'Full', fullHeight],
            ] as const
          ).map(([value, label, height]) => (
            <button
              key={value}
              onClick={() => setCut(value)}
              title={`Walls cut at ${height.toFixed(2)} m`}
              className={`${control} ${cut === value ? 'bg-violet-900/80 text-violet-100' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="h-4 w-[1px] bg-slate-700" />

        <div className="flex items-center gap-1.5" data-testid="item-display">
          <span>Items:</span>
          {ITEM_DISPLAYS.map(({value, label, title}) => (
            <button
              key={value}
              onClick={() => setDisplay(value)}
              title={title}
              className={`${control} ${display === value ? 'bg-violet-900/80 text-violet-100' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>

        {canArrange && (
          <>
            <div className="h-4 w-[1px] bg-slate-700" />
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setArranging((on) => !on)}
                data-testid="arrange-toggle"
                aria-pressed={moving}
                title={moving ? 'Let the view turn and pan again' : 'Hold the view still and drag the pieces around'}
                className={`flex items-center gap-1.5 ${control} ${moving ? 'bg-amber-700/80 text-amber-50 hover:bg-amber-600' : ''}`}
              >
                {moving ? <Hand className="w-3.5 h-3.5" /> : <Move className="w-3.5 h-3.5" />}
                {moving ? 'Done moving' : 'Move items'}
              </button>
              {moving && selectedItemId && onRotateItem && (
                <>
                  <button onClick={() => onRotateItem(selectedItemId, -TURN_STEP)} className={control} title={`Turn the chosen piece ${TURN_STEP}° anticlockwise`}>
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => onRotateItem(selectedItemId, TURN_STEP)} className={control} title={`Turn the chosen piece ${TURN_STEP}° clockwise`}>
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </>
        )}

        <div className="h-4 w-[1px] bg-slate-700" />

        <fieldset disabled={moving} className={`contents ${moving ? '[&>*]:opacity-40' : ''}`}>
        <div className="flex items-center gap-1.5">
          <span>Turn:</span>
          <button onClick={() => setAzimuth((a) => (a + 315) % 360)} className={control} title="Rotate left 45°">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono w-10 text-center text-slate-200">{Math.round(azimuth)}°</span>
          <button onClick={() => setAzimuth((a) => (a + 45) % 360)} className={control} title="Rotate right 45°">
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span>Tilt:</span>
          <input
            type="range"
            min={MIN_ELEVATION}
            max={MAX_ELEVATION}
            value={elevation}
            onChange={(event) => setElevation(Number(event.target.value))}
            className="w-24 accent-violet-500"
          />
          <span className="font-mono w-8 text-slate-200">{Math.round(elevation)}°</span>
        </div>

        <div className="h-4 w-[1px] bg-slate-700" />

        <div className="flex items-center gap-1">
          <button
            onClick={() => setCamera((c) => ({...c, zoom: Math.max(MIN_ZOOM, c.zoom / 1.2)}))}
            className={control}
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setCamera((c) => ({...c, zoom: Math.min(MAX_ZOOM, c.zoom * 1.2)}))}
            className={control}
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setAzimuth(DEFAULT_AZIMUTH);
              setElevation(DEFAULT_ELEVATION);
              setCamera({zoom: 1, pan: {x: 0, y: 0}});
            }}
            className={control}
            title="Reset the view"
          >
            Reset
          </button>
        </div>
        </fieldset>

        {onRenderDollhouse && (
          <>
            <div className="h-4 w-[1px] bg-slate-700" />
            <button
              onClick={() => onRenderDollhouse(capture(), azimuth, elevation, cutHeight)}
              disabled={rendering}
              title="Render this view as a dollhouse image"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold transition-colors"
            >
              {rendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {rendering ? 'Rendering' : 'Dollhouse render'}
            </button>
          </>
        )}
      </div>

      <div className="absolute bottom-4 left-4 z-10 text-[10px] text-slate-500 bg-slate-900/80 px-2 py-1 rounded">
        {moving
          ? 'view held · drag a piece to move it · click a piece to choose it, the floor to let it go · the plan and walkthrough follow'
          : coarse
            ? 'drag to turn · two fingers to zoom and move · tap a floor to choose its room'
            : 'drag to turn · shift-drag or right-drag to pan · scroll or pinch to zoom · click a floor to choose its room'}
      </div>

      <div
        ref={hostRef}
        className={`absolute inset-0 ${
          moving
            ? dragRef.current?.mode === 'item'
              ? 'cursor-grabbing'
              : overItem
                ? 'cursor-move'
                : 'cursor-default'
            : 'cursor-grab active:cursor-grabbing'
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
        // A pinch arrives as ctrl+wheel and usePinchZoom has already taken it.
        onWheel={(event) => {
          if (event.ctrlKey || moving) return;
          zoomAbout(event.deltaY > 0 ? 1 / 1.1 : 1.1, {x: event.clientX, y: event.clientY});
        }}
        // Without this the browser keeps the touch gestures for itself.
        style={{touchAction: 'none'}}
      >
        {/* The canvas goes first; the labels float over it. */}
        {showRoomLabels && (
          <div className="absolute inset-0 pointer-events-none" id="axonometric-labels">
            {APARTMENT_DATA.rooms.map((room) => (
              <div
                key={room.id}
                ref={(element) => {
                  if (element) labelRefs.current.set(room.id, element);
                  else labelRefs.current.delete(room.id);
                }}
                className="absolute left-0 top-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-slate-900/85 border border-slate-700 text-[11px] font-bold text-slate-200"
              >
                {room.code} {room.name}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
