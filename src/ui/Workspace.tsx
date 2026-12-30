/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The open project: the plan, the 3D views, and the registry beside them.
 * Mounted afresh for each project, which starts from that project's data and
 * saves its changes back as they happen.
 */

import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APARTMENT_DATA } from '../data/floorplanData';
import { Point2D, RoomData } from '../types/floorplan';
import { FloorPlanSVG, MAX_PLAN_ZOOM, MIN_PLAN_ZOOM } from './plan/FloorPlanSVG';
import { IsometricView } from './IsometricView';
import { RoomInspector } from './RoomInspector';
import { LayerControls } from './LayerControls';
import { StructuralDataTable } from './StructuralDataTable';
import { ExportModal } from './ExportModal';
import { ItemsPanel } from './items/ItemsPanel';
import { PlaceContext, PlaceState } from './hooks/usePlace';
import { withSunFromTime } from '../data/sunlight';
import { GuidesPanel } from './GuidesPanel';
import { Guide } from '../types/guides';
import { guideBetween, MAX_GUIDES, MIN_GUIDE_LENGTH_M, newGuide } from '../data/guides';
import { DollhouseOverlay } from './DollhouseOverlay';
import { buildDollhousePrompt, referencesToSend } from '../data/renderPrompt';
import { DerivedPlanSource } from './plan/DerivedPlanSource';
import { describeRenderUsage } from '../data/renderUsage';
import { BlenderStill, useBlender } from './blender/useBlender';
import { BlenderSceneInput } from './blender/builder';
import { dollhouseCamera } from './blender/camera';
import { useItems } from './hooks/useItems';
import { useFlooring } from './hooks/useFlooring';
import { ProjectStore } from '../projects/store';
import { useAutosave } from '../projects/useAutosave';
import { SaveStatusChip } from './SaveStatusChip';
import { useProductAppearance } from './hooks/useProductAppearance';
import { useModelAnatomy } from './hooks/useModelAnatomy';
import { useLightingBackfill } from './hooks/useLightingBackfill';
import { ModelQueueContext, useModelQueue } from './hooks/useModelQueue';
import { ModelsChip, ModelsDialog, ModelsOverlay } from './items/ModelQueuePanel';
import { CeilingHeights } from '../types/ceilings';
import { Item, ItemMode } from '../types/items';
import { ProjectContent, ProjectDocument } from '../types/project';
import { aiBridge } from '../app/aiBridge';
import { appIdentity } from '../app/identity';
import { mcpBridge } from '../app/mcpBridge';
import {
  applyStageFields,
  roomToSelect,
  useWorkspaceScene,
  WorkspaceContext,
  workspaceDialogs,
  workspacePanels,
  WorkspaceStage,
  WorkspaceStageResult,
  workspaceStages,
  workspaceTabs,
  workspaceToolbarButtons,
} from './workspace/extensions';
import { Surroundings } from '../types/surroundings';
import { Balustrade } from '../types/terrace';
import {
  ArrowLeftRight,
  Compass,
  Box,
  ChevronLeft,
  FileSpreadsheet,
  BookOpen,
  Download,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Info,
  Crosshair,
  Factory,
  Home,
  Package,
  PenLine,
} from 'lucide-react';
import { WallsPanel } from './plan/WallsPanel';
import { useWallEdits } from './hooks/useWallEdits';
import { addWall, newWall, removeWall, WallType } from '../data/wallEdits';
import { VendorChoice } from '../types/vendors';
import { allFrom, CompareChoice, matchItems, rekey, shownPieces, switchPair, takeFromB } from '../data/compare';
import { ComparePanel } from './compare/ComparePanel';
import { CompareStart } from './compare/CompareStart';

interface WorkspaceProps {
  project: ProjectDocument;
  store: ProjectStore;
  /** Back to the project list, once the latest changes are saved. */
  onExit: () => void;
}

/** An app part's stage as it ran this render, with what passes its value down. */
interface StageRun {
  id: string;
  Provider: WorkspaceStage['Provider'];
  result: WorkspaceStageResult;
}

/** The stages' Providers around the workspace, the first registered outermost. */
function Staged({ runs, children }: { runs: StageRun[]; children: ReactNode }) {
  return <>{runs.reduceRight<ReactNode>((inner, { Provider, result }) => (Provider ? <Provider value={result.value}>{inner}</Provider> : inner), children)}</>;
}

/** The app parts' fields of a Blender still, read where their Providers give them. */
function SceneFields({ into }: { into: React.RefObject<Partial<BlenderSceneInput>> }) {
  into.current = useWorkspaceScene().blender;
  return null;
}

/** Whether a view shows while comparing: the 3D view, and the app parts' tabs that offer it. */
const showsComparing = (view: string) => view === '3d' || workspaceTabs().some((tab) => tab.id === view && tab.whileComparing);

export function Workspace({ project, store, onExit }: WorkspaceProps) {
  // Navigation View Tab: the plan, 3D, the schedules, the reference, or an app part's tab by its id.
  const [activeView, setActiveView] = useState<string>('2d');

  // Selected Room: the plan, the 3D view and the inspector set it; the items panel and the app parts' tabs, panels and
  // buttons set it by its id, with the open plan's room of that id (or none).
  const [selectedRoom, setSelectedRoom] = useState<RoomData | null>(null);
  const selectRoom = useCallback((id: string | null) => setSelectedRoom(roomToSelect(APARTMENT_DATA.rooms, id)), []);

  // Inspector Sidebar
  const [showInspector, setShowInspector] = useState(true);
  // The room, the items, the guides, the walls, or an app part's panel by its id.
  const [sidebarTab, setSidebarTab] = useState<string>('inspector');

  // The item registry, per-room flooring choices and the terrace edge, all
  // saved back to the project.
  // Domestic or industrial: chosen on the project list, and fixed while the
  // project is open. It decides the item lists and which functions are offered.
  const itemMode: ItemMode = project.itemMode;
  const domestic = itemMode === 'domestic';
  const registry = useItems(project.items, itemMode);
  // Each product photo read for its cut-out and colours, in the background.
  useProductAppearance(registry.items, registry.applyToPhoto);
  // Their 3D models, made one after another; the notice, the list and the progress are below.
  const modelQueue = useModelQueue(registry.items, registry.applyToPhoto);
  // What each model shows of its piece's form, read as soon as it is made and stored with it, for the prompts.
  useModelAnatomy(registry.items, registry.applyToPhoto);
  // The lighting data of each lamp added before it was kept, read once off its product page, in the background.
  useLightingBackfill(registry.items, registry.recordLighting);
  const [showModels, setShowModels] = useState(false);
  const flooring = useFlooring(project.flooring);
  const [balustrade, setBalustrade] = useState<Balustrade>(project.balustrade);
  const [surroundings, setSurroundings] = useState<Surroundings>(project.surroundings);
  const [ceilings, setCeilings] = useState<CeilingHeights>(project.ceilings);
  const [guides, setGuides] = useState<Guide[]>(project.guides);
  // Switch & check: this project's pieces against another's on the same plan, shown in 3D and the tabs that offer it.
  const [comparing, setComparing] = useState<{ other: ProjectDocument; items: Item[] } | null>(null);
  // The app parts' own state (blok-core/ui/workspace/extensions), in registration order: the stages of the plan as
  // drawn, then the walls as changed here over the plan they leave, then the stages of those walls.
  const stageInput = { project, ceilings, registry, itemMode, surroundings, balustrade, comparing: Boolean(comparing), openTab: setActiveView };
  const runs = new Map<string, StageRun>();
  let staged = project.plan;
  for (const { id, Provider, use } of workspaceStages('plan')) {
    const result = use({ ...stageInput, plan: staged });
    runs.set(id, { id, Provider, result });
    staged = result.plan ?? staged;
  }
  // The walls as changed here, over those read from the drawing; the active plan follows them.
  const wallEdits = useWallEdits(staged, project.editedWalls);
  let plan = wallEdits.plan;
  for (const { id, Provider, use } of workspaceStages('walls')) {
    const result = use({ ...stageInput, plan });
    runs.set(id, { id, Provider, result });
    plan = result.plan ?? plan;
  }
  const stageRuns = workspaceStages().map(({ id }) => runs.get(id)!);
  // Where the building is on the map, for the sun: as an app part finds it from the address, or nowhere.
  const nowhere = useMemo<PlaceState>(
    () => ({ place: null, loading: false, address: Boolean(surroundings.address.trim()), error: null }),
    [surroundings.address]
  );
  const placeState = stageRuns.find((run) => run.result.place)?.result.place ?? nowhere;
  const place = placeState.place;
  // A sun set by a day and an hour is worked out again where the address is found, or found anew.
  useEffect(() => {
    if (!place) return;
    setSurroundings((current) => {
      const sunlight = withSunFromTime(current.sunlight, place);
      return sunlight === current.sunlight ? current : { ...current, sunlight };
    });
  }, [place?.lat, place?.lng]);
  // Which of the app's vendors this project's products are looked for at, and the price it compares by.
  const [vendorChoice, setVendorChoice] = useState<VendorChoice>(project.vendorChoice);
  // The stages' own fields, in registration order, after the rest.
  const stageContent = stageRuns.map((run) => run.result.content ?? {});
  const content = useMemo<ProjectContent>(
    () => Object.assign({ items: registry.items, itemMode, flooring: flooring.byRoom, balustrade, surroundings, ceilings, guides, editedWalls: wallEdits.edited, vendorChoice }, ...stageContent) as ProjectContent,
    [registry.items, itemMode, flooring.byRoom, balustrade, surroundings, ceilings, guides, wallEdits.edited, vendorChoice, ...stageContent.flatMap((fields) => Object.values(fields))]
  );
  // A guide and a piece are never picked at once: the arrow keys move whichever is.
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(true);
  const [snapToGuides, setSnapToGuides] = useState(true);
  const selectGuide = (id: string | null) => {
    setSelectedGuideId(id);
    if (id && registry.selectedId) registry.select(null);
  };
  useEffect(() => {
    if (registry.selectedId) setSelectedGuideId(null);
  }, [registry.selectedId]);
  const changeGuide = (guide: Guide) => setGuides((current) => current.map((g) => (g.id === guide.id ? guide : g)));
  const removeGuide = (id: string) => {
    setGuides((current) => current.filter((g) => g.id !== id));
    setSelectedGuideId((current) => (current === id ? null : current));
  };
  // Drawing a guide on the plan: one guide a time, then back to placing.
  const [drawingGuide, setDrawingGuide] = useState(false);
  const addGuide = (guide: Guide) => {
    setGuides((current) => (current.length >= MAX_GUIDES ? current : [...current, guide]));
    selectGuide(guide.id);
    setShowGuides(true);
    setShowInspector(true);
    setSidebarTab('guides');
  };
  const drawGuide = (from: Point2D, to: Point2D | null) => {
    setDrawingGuide(false);
    const drawn = to && Math.hypot(to.x - from.x, to.y - from.y) >= MIN_GUIDE_LENGTH_M;
    // A click with no drag: a guide through that point, wall to wall.
    addGuide(drawn ? guideBetween(from, to) : newGuide(from, 0));
  };
  // Where a new guide goes: through the picked piece, the picked room, or the middle of the flat.
  const newGuideAt = registry.selected
    ? { x: registry.selected.placement.x, y: registry.selected.placement.y }
    : selectedRoom
      ? selectedRoom.labelPosition
      : {
          x: (APARTMENT_DATA.boundingBox.minX + APARTMENT_DATA.boundingBox.maxX) / 2,
          y: (APARTMENT_DATA.boundingBox.minY + APARTMENT_DATA.boundingBox.maxY) / 2,
        };
  const autosave = useAutosave(store, project.id, content);

  // Fields another program sets in this project (the bridge's project.apply: a phone's lamps, doors and kitchen choice,
  // through the relay) go to the app parts that keep them, as the stages ran last. Saved once the render that shows them
  // is committed: the effect below runs after the autosave's own (declared above it), so the saver has the new content.
  const stageRunsNow = useRef(stageRuns);
  stageRunsNow.current = stageRuns;
  const [appliedTick, setAppliedTick] = useState(0);
  const afterApplied = useRef<Array<() => void>>([]);
  useEffect(() => {
    for (const settle of afterApplied.current.splice(0)) settle();
  }, [appliedTick]);
  const committed = useCallback(
    () =>
      new Promise<void>((resolve) => {
        afterApplied.current.push(resolve);
        setAppliedTick((tick) => tick + 1);
      }),
    []
  );

  // An assistant's changes to this project's items (the MCP server, through the app): applied here, so they are
  // shown and saved with the rest, rather than written under the window's feet. The desktop app's own bridge, or in a
  // browser the web one an app set (mcpBridge).
  const { applyChange } = registry;
  useEffect(() => {
    const mcp = mcpBridge();
    if (!mcp) return;
    mcp.workspace(project.id);
    const stop = mcp.onChange((request) => {
      if (request.projectId !== project.id) return;
      try {
        mcp.reply(request.requestId, { ok: true, item: applyChange(request.change) });
      } catch (error) {
        mcp.reply(request.requestId, { ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    // The project is saved once its user has been still for a while, not at each change: a tool about to read the
    // file has what waits written first. A moment's wait lets a change just taken from an assistant be committed.
    const stopFlush = mcp.onFlush((request) => {
      if (request.projectId !== project.id) return;
      window.setTimeout(() => {
        autosave.flush().then(
          () => mcp.flushed(request.requestId, { ok: true }),
          (error) => mcp.flushed(request.requestId, { ok: false, error: error instanceof Error ? error.message : String(error) }),
        );
      }, 30);
    });
    // Another program's fields (project.apply): taken by the parts that keep them, saved, then answered. A bridge made
    // before blok-core 0.6.23 has no onApply, and the window takes none.
    const stopApply = mcp.onApply?.((request) => {
      if (request.projectId !== project.id) return;
      void applyStageFields(stageRunsNow.current, request.fields, { committed, save: autosave.flush }).then((answer) =>
        mcp.applied?.(request.requestId, answer)
      );
    });
    return () => {
      stop();
      stopFlush();
      stopApply?.();
      mcp.workspace(null);
    };
  }, [project.id, applyChange, autosave, committed]);

  useEffect(() => {
    document.title = `${project.name} · ${appIdentity().name}`;
  }, [project.name]);

  const [leaving, setLeaving] = useState(false);
  const leave = async () => {
    setLeaving(true);
    try {
      await autosave.flush();
    } catch {
      // Rare enough that a native prompt is fine here.
      if (!window.confirm('The latest changes could not be saved. Leave this project anyway?')) {
        setLeaving(false);
        return;
      }
    }
    onExit();
  };

  // Dollhouse render, driven from the axonometric view.
  const [dollhouse, setDollhouse] = useState<{
    open: boolean;
    busy: boolean;
    error: string | null;
    file: string | null;
    prompt: string;
    reference: string | null;
    usage: string | null;
    /** The axonometric's view it was asked from, for a Blender still of the same. */
    view: {azimuth: number; elevation: number; cut: number} | null;
    references: {label: string; file: string}[];
    still: BlenderStill | null;
  }>({open: false, busy: false, error: null, file: null, prompt: '', reference: null, usage: null, view: null, references: [], still: null});
  const dollhouseBlender = useBlender(true);
  const sceneFields = useRef<Partial<BlenderSceneInput>>({});

  // The axonometric hands over its view as a PNG; null if it could not read it back.
  const renderDollhouse = async (reference: string | null, azimuth: number, elevation: number, cut: number) => {
    const {prompt, referenceImages} = buildDollhousePrompt(
      registry.items,
      flooring.byRoom,
      azimuth,
      elevation,
      balustrade,
      surroundings,
      ceilings
    );
    const references = referencesToSend(referenceImages);
    // With Blender here, the overlay opens on its still, and the AI render waits to be asked for: it starts from the still.
    const waits = dollhouseBlender.available;
    setDollhouse({open: true, busy: !waits, error: null, file: null, prompt, reference, usage: null, view: {azimuth, elevation, cut}, references, still: null});
    if (!waits) {
      await generateDollhouse(prompt, reference, references, null);
      return;
    }
    // The same view rendered before, or one from an angle near enough: its still at once.
    const found = await dollhouseBlender.kept(dollhouseInput({azimuth, elevation, cut}), {passes: ['full'], near: true});
    if (found) setDollhouse((current) => (current.view?.azimuth === azimuth && current.view?.elevation === elevation && current.view?.cut === cut && !current.still ? {...current, still: found} : current));
  };

  /** The dollhouse's view in Blender: orthographic, from the axonometric's angle, the walls cut where it cuts them. */
  const dollhouseInput = (view: {azimuth: number; elevation: number; cut: number}) => ({
    items: registry.items,
    camera: dollhouseCamera(view.azimuth, view.elevation, view.cut),
    flooring: flooring.byRoom,
    balustrade,
    surroundings,
    ceilings,
    cut: view.cut,
    ...sceneFields.current,
  });

  const renderDollhouseStill = async () => {
    const view = dollhouse.view;
    if (!view) return;
    const made = await dollhouseBlender.render(dollhouseInput(view), {passes: ['full'], kind: 'dollhouse'});
    if (made) setDollhouse((current) => ({...current, still: made}));
  };

  const generateDollhouse = async (prompt: string, reference: string | null, references: {label: string; file: string}[], still: BlenderStill | null) => {
    // A failed capture is not fatal: the prompt alone still produces
    // something, it just will not follow the layout.
    setDollhouse((current) => ({...current, busy: true, error: null}));
    const ai = aiBridge();
    if (!ai) {
      setDollhouse((current) => ({
        ...current,
        busy: false,
        error: 'Image generation needs the desktop app. The prompt below works anywhere.',
      }));
      return;
    }

    try {
      const result = await ai.generateRoomImage({prompt, referencePng: still ? null : reference, references, ...(still ? {blenderJob: still.key} : {})});
      setDollhouse((current) => ({
        ...current,
        busy: false,
        file: result.file,
        reference,
        usage: describeRenderUsage(result.usage, result.model),
      }));
    } catch (error) {
      setDollhouse((current) => ({
        ...current,
        busy: false,
        reference,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  };

  const [pickingCompare, setPickingCompare] = useState(false);
  const [compareChoice, setCompareChoice] = useState<CompareChoice>({ sides: {}, hiddenA: new Set(), shownB: new Set() });
  const [compareHighlight, setCompareHighlight] = useState<string | null>(null);
  const comparison = useMemo(() => (comparing ? matchItems(registry.items, comparing.items) : null), [registry.items, comparing]);
  const shownPiecesNow = useMemo(() => (comparison ? shownPieces(comparison, compareChoice) : []), [comparison, compareChoice]);
  const compareItems = useMemo(() => shownPiecesNow.map((piece) => piece.item), [shownPiecesNow]);
  const startCompare = (other: ProjectDocument) => {
    const items = rekey(other.items);
    setComparing({ other, items });
    setCompareChoice(allFrom(matchItems(registry.items, items), 'a'));
    setPickingCompare(false);
    registry.select(null);
    setActiveView((view) => (showsComparing(view) ? view : '3d'));
    setShowInspector(true);
  };
  const takeIntoThis = (taken: Item[]) => {
    if (!comparison || !comparing) return;
    const { remove, add } = takeFromB(comparison, comparing.items, taken, () => globalThis.crypto.randomUUID());
    for (const id of remove) registry.applyChange({ kind: 'remove', itemId: id });
    for (const item of add) registry.applyChange({ kind: 'add', item });
  };
  // Only the 3D views compare; the plan and the rest are this project's own.
  useEffect(() => {
    if (comparing && !showsComparing(activeView)) setActiveView('3d');
  }, [comparing, activeView]);

  // Picking a piece on the plan should reveal its controls without a second click.
  const selectedItemId = registry.selectedId;
  useEffect(() => {
    if (selectedItemId) setSidebarTab('items');
  }, [selectedItemId]);

  // Export Modal
  const [showExportModal, setShowExportModal] = useState(false);

  // 2D CAD Layer Visibility States
  const [showPinkAreas, setShowPinkAreas] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [showWindows, setShowWindows] = useState(true);
  const [showDoors, setShowDoors] = useState(true);
  const [showKitchenAppliances, setShowKitchenAppliances] = useState(true);
  const [showBathAppliances, setShowBathAppliances] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showRoomLabels, setShowRoomLabels] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showItems, setShowItems] = useState(true);
  // The trades' sheets are dense; they start hidden.
  const [showElectrical, setShowElectrical] = useState(false);
  const [showMechanical, setShowMechanical] = useState(false);
  // Beams, columns and drains from the drawing's layers: few, so shown.
  const [showStructure, setShowStructure] = useState(true);

  // Measure Tool
  const [measureMode, setMeasureMode] = useState(false);
  const [measureResult, setMeasureResult] = useState<number | null>(null);

  // Editing the walls: a wall picked, and the kind a press and drag lays, if one is being drawn.
  const [editWalls, setEditWalls] = useState(false);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [drawingWall, setDrawingWall] = useState<WallType | null>(null);
  const takeOutWall = (id: string) => {
    wallEdits.change((walls) => removeWall(walls, id));
    setSelectedWallId((current) => (current === id ? null : current));
  };
  const drawnWall = (start: Point2D, end: Point2D) => {
    const wall = newWall(wallEdits.walls, start, end, drawingWall ?? 'interior_partition');
    wallEdits.change((walls) => addWall(walls, wall));
    setSelectedWallId(wall.id);
    setDrawingWall(null);
  };

  // Measuring, drawing a guide and editing the walls all take the plan's
  // presses: one at a time, and only on the 2D plan.
  useEffect(() => {
    if (measureMode) {
      setDrawingGuide(false);
      setEditWalls(false);
    }
  }, [measureMode]);
  useEffect(() => {
    if (drawingGuide) {
      setMeasureMode(false);
      setEditWalls(false);
    }
  }, [drawingGuide]);
  useEffect(() => {
    if (editWalls) {
      setMeasureMode(false);
      setDrawingGuide(false);
      registry.select(null);
      setSelectedGuideId(null);
      setShowInspector(true);
      setSidebarTab('walls');
    } else {
      setDrawingWall(null);
    }
    // registry.select is stable; only the mode decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editWalls]);
  useEffect(() => {
    if (activeView !== '2d') {
      setDrawingGuide(false);
      setEditWalls(false);
    }
  }, [activeView]);
  // G starts drawing a guide, and again or Escape stops.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.key === 'g' || event.key === 'G') && activeView === '2d') {
        setDrawingGuide((drawing) => !drawing);
        event.preventDefault();
      } else if (event.key === 'Escape' && drawingGuide) {
        setDrawingGuide(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeView, drawingGuide]);

  // Zoom & Pan
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 40, y: 30 });

  const handleZoomIn = () => setZoom((z) => Math.min(MAX_PLAN_ZOOM, z + 0.2));
  const handleZoomOut = () => setZoom((z) => Math.max(MIN_PLAN_ZOOM, z - 0.2));
  const handleResetView = () => {
    setZoom(1.0);
    setPan({ x: 40, y: 30 });
    setMeasureResult(null);
  };

  // What the app parts' tabs, panels and buttons are given.
  const context: WorkspaceContext = {
    project,
    registry,
    itemMode,
    items: comparing ? compareItems : registry.items,
    comparing: Boolean(comparing),
    flooring,
    balustrade,
    ceilings,
    surroundings,
    onSurroundingsChange: setSurroundings,
    plan,
    openTab: setActiveView,
    selectedRoom: selectedRoom?.id ?? null,
    selectRoom,
  };
  const tabs = workspaceTabs().filter((tab) => !tab.when || tab.when(context));
  const panels = workspacePanels().filter((panel) => !panel.when || panel.when(context));
  const openPanel = panels.find((panel) => panel.id === sidebarTab);

  return (
    <ModelQueueContext.Provider value={modelQueue}>
    <PlaceContext.Provider value={placeState}>
    <Staged runs={stageRuns}>
    <SceneFields into={sceneFields} />
    <div className="flex flex-col h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* 1. Global Navigation Header */}
      <header className="h-14 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between shrink-0 z-20">
        {/* Brand & Project Identity */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => { void leave(); }}
            disabled={leaving}
            title="Save and go back to the project list"
            className="flex items-center gap-1 pl-1.5 pr-2.5 h-8 rounded-lg bg-gradient-to-br from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 disabled:opacity-60 text-white text-xs font-semibold shadow-md shadow-rose-950 transition-colors shrink-0"
          >
            {leaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronLeft className="w-4 h-4" />}
            Projects
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-sm tracking-tight text-white truncate max-w-[16rem]" title={project.name}>
                {project.name}
              </h1>
              <span className="font-mono text-[10px] bg-slate-800 text-rose-300 px-1.5 py-0.5 rounded border border-slate-700 shrink-0">
                ARCHITECTURAL MODEL
              </span>
              <span
                data-testid="project-type"
                title="Domestic or industrial is chosen on the project list."
                className="flex items-center gap-1 font-mono text-[10px] uppercase bg-amber-950/60 text-amber-200 px-1.5 py-0.5 rounded border border-amber-900/70 shrink-0"
              >
                {domestic ? <Home className="w-3 h-3" /> : <Factory className="w-3 h-3" />}
                {domestic ? 'Domestic' : 'Industrial'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {APARTMENT_DATA.netLivingArea} m² Net Living · {APARTMENT_DATA.balconyArea} m² Balcony ·{' '}
              {APARTMENT_DATA.openings.filter((opening) => opening.type === 'window').length} Windows ·{' '}
              {APARTMENT_DATA.openings.filter((opening) => opening.type === 'door').length} Doors
            </div>
          </div>
        </div>

        {/* View Mode Switcher (Clean Segmented Buttons) */}
        <div className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-lg text-xs font-medium">
          <button
            onClick={() => setActiveView('2d')}
            disabled={Boolean(comparing)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              activeView === '2d'
                ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>2D CAD Floor Plan</span>
          </button>

          <button
            onClick={() => setActiveView('3d')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              activeView === '3d'
                ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>3D Axonometric</span>
          </button>

          {tabs.map(({ id, label, icon: Icon, whileComparing }) => (
            <button
              key={id}
              onClick={() => setActiveView(id)}
              disabled={Boolean(comparing) && !whileComparing}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                activeView === id
                  ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}

          <button
            onClick={() => setActiveView('schedules')}
            disabled={Boolean(comparing)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              activeView === 'schedules'
                ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Structural Schedules</span>
          </button>

          <button
            onClick={() => setActiveView('reference')}
            disabled={Boolean(comparing)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              activeView === 'reference'
                ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Blueprint Interpretation</span>
          </button>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <SaveStatusChip autosave={autosave} storeKind={store.kind} />

          <ModelsChip queue={modelQueue} onOpen={() => setShowModels(true)} />

          {workspaceToolbarButtons().map(({ id, Button }) => (
            <Button key={id} {...context} />
          ))}

          <button
            onClick={() => (comparing ? setComparing(null) : setPickingCompare(true))}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
              comparing ? 'bg-sky-800 border-sky-600 text-white' : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
            title={comparing ? `Leave switch & check with ${comparing.other.name}` : 'Compare this project with another on the same floor plan, piece by piece'}
            data-testid="compare-open"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span className={comparing ? '' : 'hidden 2xl:inline'}>{comparing ? 'Comparing' : 'Compare'}</span>
          </button>

          <button
            onClick={() => setShowExportModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md shadow-rose-950 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CAD Data</span>
          </button>

          <button
            onClick={() => setShowInspector((s) => !s)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors"
            title={showInspector ? 'Hide Inspector' : 'Show Inspector'}
          >
            {showInspector ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* 2. Sub-Toolbar: Architectural Layers (Visible in 2D & 3D) */}
      {activeView === '2d' && (
        <LayerControls
          showPinkAreas={showPinkAreas}
          setShowPinkAreas={setShowPinkAreas}
          showWalls={showWalls}
          setShowWalls={setShowWalls}
          showWindows={showWindows}
          setShowWindows={setShowWindows}
          showDoors={showDoors}
          setShowDoors={setShowDoors}
          showKitchenAppliances={showKitchenAppliances}
          setShowKitchenAppliances={setShowKitchenAppliances}
          showBathAppliances={showBathAppliances}
          setShowBathAppliances={setShowBathAppliances}
          showDimensions={showDimensions}
          setShowDimensions={setShowDimensions}
          showRoomLabels={showRoomLabels}
          setShowRoomLabels={setShowRoomLabels}
          showGrid={showGrid}
          setShowGrid={setShowGrid}
          showItems={showItems}
          setShowItems={setShowItems}
          showGuides={showGuides}
          setShowGuides={setShowGuides}
          guideCount={guides.length}
          electrical={APARTMENT_DATA.services?.electrical?.sheet ?? null}
          mechanical={APARTMENT_DATA.services?.mechanical?.sheet ?? null}
          showElectrical={showElectrical}
          setShowElectrical={setShowElectrical}
          showMechanical={showMechanical}
          setShowMechanical={setShowMechanical}
          structureCount={APARTMENT_DATA.layerFeatures?.length ?? 0}
          showStructure={showStructure}
          setShowStructure={setShowStructure}
          measureMode={measureMode}
          setMeasureMode={setMeasureMode}
          measureResult={measureResult}
          editWalls={editWalls}
          setEditWalls={setEditWalls}
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetView={handleResetView}
        />
      )}

      {/* 3. Main Workspace Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Central Viewport */}
        <main className="flex-1 relative overflow-hidden bg-slate-950">
          {activeView === '2d' && (
            <FloorPlanSVG
              selectedRoom={selectedRoom}
              onSelectRoom={setSelectedRoom}
              showPinkAreas={showPinkAreas}
              showWalls={showWalls}
              showWindows={showWindows}
              showDoors={showDoors}
              showKitchenAppliances={showKitchenAppliances}
              showBathAppliances={showBathAppliances}
              showDimensions={showDimensions}
              showRoomLabels={showRoomLabels}
              showGrid={showGrid}
              measureMode={measureMode}
              onMeasureResult={setMeasureResult}
              zoom={zoom}
              pan={pan}
              onPanChange={setPan}
              onZoomChange={setZoom}
              registry={registry}
              showItems={showItems}
              showElectrical={showElectrical}
              showMechanical={showMechanical}
              showStructure={showStructure}
              guides={guides}
              showGuides={showGuides}
              snapToGuides={snapToGuides}
              selectedGuideId={selectedGuideId}
              onSelectGuide={(id) => {
                selectGuide(id);
                if (id) {
                  setShowInspector(true);
                  setSidebarTab('guides');
                }
              }}
              onChangeGuide={changeGuide}
              onRemoveGuide={removeGuide}
              drawingGuide={drawingGuide}
              onDrawGuide={drawGuide}
              balustrade={balustrade}
              wallEditing={
                editWalls
                  ? {
                      walls: wallEdits.walls,
                      selectedId: selectedWallId,
                      onSelect: setSelectedWallId,
                      begin: wallEdits.begin,
                      preview: wallEdits.preview,
                      end: wallEdits.end,
                      change: wallEdits.change,
                      onRemove: takeOutWall,
                      onUndo: wallEdits.undo,
                      onRedo: wallEdits.redo,
                      drawing: drawingWall,
                      onDrawn: drawnWall,
                    }
                  : null
              }
            />
          )}

          {activeView === '3d' && (
            <IsometricView
              selectedRoom={selectedRoom}
              onSelectRoom={setSelectedRoom}
              showWalls={showWalls}
              showAppliances={showKitchenAppliances || showBathAppliances}
              showRoomLabels={showRoomLabels}
              items={comparing ? compareItems : registry.items}
              flooringByRoom={flooring.byRoom}
              balustrade={balustrade}
              ceilings={ceilings}
              plan={plan}
              onRenderDollhouse={(reference, azimuth, elevation, cut) => { void renderDollhouse(reference, azimuth, elevation, cut); }}
              rendering={dollhouse.busy}
              selectedItemId={comparing ? compareHighlight : registry.selectedId}
              onSelectItem={comparing ? setCompareHighlight : registry.select}
              // While comparing, the pieces are looked at, not moved.
              onMoveItem={comparing ? () => {} : registry.move}
              onRotateItem={comparing ? () => {} : registry.rotate}
            />
          )}

          {tabs.map(({ id, Panel }) => activeView === id && <Panel key={id} {...context} />)}

          {activeView === 'schedules' && <StructuralDataTable ceilings={ceilings} />}

          {activeView === 'reference' && <DerivedPlanSource projectId={project.id} documents={project.documents} />}

          <ModelsOverlay queue={modelQueue} onOpen={() => setShowModels(true)} />
        </main>

        {/* Switch & check's panel, beside the 3D view and the tabs that compare */}
        {comparing && comparison && showInspector && (
          <aside className="w-80 lg:w-96 shrink-0 h-full z-10 flex flex-col bg-slate-900 border-l border-slate-800">
            <ComparePanel
              nameA={project.name}
              nameB={comparing.other.name}
              comparison={comparison}
              choice={compareChoice}
              shown={shownPiecesNow}
              bItems={comparing.items}
              highlight={compareHighlight}
              onHighlight={setCompareHighlight}
              onAll={(side) => setCompareChoice(allFrom(comparison, side))}
              onSwitch={(key, side) => setCompareChoice((choice) => switchPair(comparison, choice, key, side))}
              onToggleA={(id) =>
                setCompareChoice((choice) => {
                  const hiddenA = new Set(choice.hiddenA);
                  if (hiddenA.has(id)) hiddenA.delete(id);
                  else hiddenA.add(id);
                  return { ...choice, hiddenA };
                })
              }
              onToggleB={(id) =>
                setCompareChoice((choice) => {
                  const shownB = new Set(choice.shownB);
                  if (shownB.has(id)) shownB.delete(id);
                  else shownB.add(id);
                  return { ...choice, shownB };
                })
              }
              onTake={takeIntoThis}
              onExit={() => setComparing(null)}
            />
          </aside>
        )}

        {/* Right Inspector Sidebar */}
        {!comparing && showInspector && (activeView === '2d' || activeView === '3d') && (
          <aside className="w-80 lg:w-96 shrink-0 h-full z-10 flex flex-col bg-slate-900 border-l border-slate-800">
            {/* Sidebar mode switch: room facts, the item registry, or the guides */}
            <div className="flex items-center gap-1 p-1.5 border-b border-slate-800 shrink-0">
              <button
                onClick={() => setSidebarTab('inspector')}
                className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  sidebarTab === 'inspector'
                    ? 'bg-rose-950/80 text-rose-200 border border-rose-800/80'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
                Room Inspector
              </button>
              <button
                onClick={() => setSidebarTab('items')}
                className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  sidebarTab === 'items'
                    ? 'bg-amber-950/80 text-amber-200 border border-amber-800/80'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                Items
                {registry.items.length > 0 && (
                  <span className="font-mono text-[9px] px-1 rounded bg-slate-800 text-slate-300">
                    {registry.items.length}
                  </span>
                )}
              </button>
              {panels.map(({ id, label, icon: Icon, accent, testId }) => (
                <button
                  key={id}
                  onClick={() => setSidebarTab(id)}
                  data-testid={testId}
                  className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    sidebarTab === id ? accent : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
              <button
                onClick={() => setSidebarTab('guides')}
                className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  sidebarTab === 'guides'
                    ? 'bg-cyan-950/80 text-cyan-200 border border-cyan-800/80'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                Guides
                {guides.length > 0 && (
                  <span className="font-mono text-[9px] px-1 rounded bg-slate-800 text-slate-300">{guides.length}</span>
                )}
              </button>
              <button
                onClick={() => setSidebarTab('walls')}
                data-testid="walls-tab"
                className={`flex-1 min-w-0 flex items-center justify-center gap-1 px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  sidebarTab === 'walls'
                    ? 'bg-fuchsia-950/80 text-fuchsia-200 border border-fuchsia-800/80'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <PenLine className="w-3.5 h-3.5" />
                Walls
              </button>
            </div>

            <div className="flex-1 min-h-0">
              {sidebarTab === 'walls' ? (
                <WallsPanel
                  edits={wallEdits}
                  original={project.plan.walls}
                  editing={editWalls}
                  onEditing={setEditWalls}
                  canEdit={activeView === '2d'}
                  selectedId={selectedWallId}
                  onSelect={(id) => {
                    setSelectedWallId(id);
                    if (id) setEditWalls(true);
                  }}
                  drawing={drawingWall}
                  onDrawing={setDrawingWall}
                  onRemove={takeOutWall}
                />
              ) : sidebarTab === 'guides' ? (
                <GuidesPanel
                  guides={guides}
                  onChange={setGuides}
                  selectedId={selectedGuideId}
                  onSelect={selectGuide}
                  showGuides={showGuides}
                  onShowGuides={setShowGuides}
                  snapToGuides={snapToGuides}
                  onSnapToGuides={setSnapToGuides}
                  piece={registry.selected}
                  placeAt={newGuideAt}
                  drawing={drawingGuide}
                  onDraw={() => setDrawingGuide((drawing) => !drawing)}
                  canDraw={activeView === '2d'}
                />
              ) : openPanel ? (
                <openPanel.Panel {...context} />
              ) : sidebarTab === 'inspector' ? (
                <RoomInspector
                  selectedRoom={selectedRoom}
                  onSelectRoom={setSelectedRoom}
                  items={registry.items}
                  flooring={flooring}
                  balustrade={balustrade}
                  onBalustradeChange={setBalustrade}
                  surroundings={surroundings}
                  onSurroundingsChange={setSurroundings}
                  ceilings={ceilings}
                  onCeilingsChange={setCeilings}
                />
              ) : (
                <ItemsPanel
                  registry={registry}
                  flooring={flooring}
                  mode={itemMode}
                  focusRoomId={selectedRoom?.id ?? null}
                  onFocusRoom={selectRoom}
                  ceilings={ceilings}
                  projectId={project.id}
                  projectName={project.name}
                  vendorChoice={vendorChoice}
                  onVendorChoice={setVendorChoice}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {pickingCompare && <CompareStart store={store} project={project} onPick={startCompare} onClose={() => setPickingCompare(false)} />}

      {/* Export Modal */}
      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        items={registry.items}
        flooring={flooring.all()}
        balustrade={balustrade}
        surroundings={surroundings}
        ceilings={ceilings}
      />

      <ModelsDialog queue={modelQueue} items={registry.items} open={showModels} onClose={() => setShowModels(false)} />

      <DollhouseOverlay
        open={dollhouse.open}
        onClose={() => setDollhouse((current) => ({...current, open: false}))}
        busy={dollhouse.busy}
        error={dollhouse.error}
        file={dollhouse.file}
        prompt={dollhouse.prompt}
        reference={dollhouse.reference}
        usage={dollhouse.usage}
        blender={dollhouseBlender}
        still={dollhouse.still}
        onRenderStill={() => { void renderDollhouseStill(); }}
        onGenerate={() => { void generateDollhouse(dollhouse.prompt, dollhouse.reference, dollhouse.references, dollhouse.still); }}
      />

      {/* The app parts' own dialogs, each opened from its own context */}
      {workspaceDialogs().map(({ id, Dialog }) => (
        <Dialog key={id} />
      ))}
    </div>
    </Staged>
    </PlaceContext.Provider>
    </ModelQueueContext.Provider>
  );
}
