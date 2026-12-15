/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Layers,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Ruler,
  Eye,
  EyeOff,
  Maximize2,
  Grid,
  Sofa,
  Square,
  Zap,
  Droplets,
  Crosshair,
  PenLine,
} from 'lucide-react';

interface LayerControlsProps {
  showPinkAreas: boolean;
  setShowPinkAreas: (v: boolean | ((p: boolean) => boolean)) => void;
  showWalls: boolean;
  setShowWalls: (v: boolean | ((p: boolean) => boolean)) => void;
  showWindows: boolean;
  setShowWindows: (v: boolean | ((p: boolean) => boolean)) => void;
  showDoors: boolean;
  setShowDoors: (v: boolean | ((p: boolean) => boolean)) => void;
  showKitchenAppliances: boolean;
  setShowKitchenAppliances: (v: boolean | ((p: boolean) => boolean)) => void;
  showBathAppliances: boolean;
  setShowBathAppliances: (v: boolean | ((p: boolean) => boolean)) => void;
  showDimensions: boolean;
  setShowDimensions: (v: boolean | ((p: boolean) => boolean)) => void;
  showRoomLabels: boolean;
  setShowRoomLabels: (v: boolean | ((p: boolean) => boolean)) => void;
  showGrid: boolean;
  setShowGrid: (v: boolean | ((p: boolean) => boolean)) => void;
  showItems: boolean;
  setShowItems: (v: boolean | ((p: boolean) => boolean)) => void;
  /** The project's guides: shown or not, and how many. */
  showGuides?: boolean;
  setShowGuides?: (v: boolean | ((p: boolean) => boolean)) => void;
  guideCount?: number;
  /** The sheet each trade's layer comes from; no toggle where there is none. */
  electrical?: string | null;
  mechanical?: string | null;
  showElectrical?: boolean;
  setShowElectrical?: (v: boolean | ((p: boolean) => boolean)) => void;
  showMechanical?: boolean;
  setShowMechanical?: (v: boolean | ((p: boolean) => boolean)) => void;
  /** How many beams, columns, drains and the like the drawing's layers gave; no toggle where none. */
  structureCount?: number;
  showStructure?: boolean;
  setShowStructure?: (v: boolean | ((p: boolean) => boolean)) => void;
  measureMode: boolean;
  setMeasureMode: (v: boolean | ((p: boolean) => boolean)) => void;
  measureResult: number | null;
  /** Changing the plan's walls on the plan. */
  editWalls?: boolean;
  setEditWalls?: (v: boolean | ((p: boolean) => boolean)) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

export const LayerControls: React.FC<LayerControlsProps> = ({
  showPinkAreas,
  setShowPinkAreas,
  showWalls,
  setShowWalls,
  showWindows,
  setShowWindows,
  showDoors,
  setShowDoors,
  showKitchenAppliances,
  setShowKitchenAppliances,
  showBathAppliances,
  setShowBathAppliances,
  showDimensions,
  setShowDimensions,
  showRoomLabels,
  setShowRoomLabels,
  showGrid,
  setShowGrid,
  showItems,
  setShowItems,
  showGuides = true,
  setShowGuides,
  guideCount = 0,
  electrical = null,
  mechanical = null,
  showElectrical = false,
  setShowElectrical,
  showMechanical = false,
  setShowMechanical,
  structureCount = 0,
  showStructure = true,
  setShowStructure,
  measureMode,
  setMeasureMode,
  measureResult,
  editWalls = false,
  setEditWalls,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetView,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs text-slate-300">
      {/* Architectural Layers Toggle Group */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-mono text-slate-400 font-bold uppercase tracking-wider mr-1 flex items-center gap-1">
          <Layers className="w-3.5 h-3.5 text-rose-400" /> Layers:
        </span>

        {/* 1. Room Areas */}
        <button
          onClick={() => setShowPinkAreas((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showPinkAreas
              ? 'bg-stone-800 border-stone-500 text-stone-100 font-semibold'
              : 'bg-slate-800/60 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle light muddy grey/white room areas"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-[#dedbd2] border border-[#a8a398]" />
          <span>Room Fills</span>
        </button>

        {/* 2. Structural Walls */}
        <button
          onClick={() => setShowWalls((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showWalls
              ? 'bg-slate-800 border-slate-600 text-white font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle solid black structural walls & pillars"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-black border border-slate-500" />
          <span>Solid Walls</span>
        </button>

        {/* 3. Windows */}
        <button
          onClick={() => setShowWindows((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showWindows
              ? 'bg-sky-950/70 border-sky-700/80 text-sky-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle blue window glazing lines"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />
          <span>Windows</span>
        </button>

        {/* 4. Doors */}
        <button
          onClick={() => setShowDoors((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showDoors
              ? 'bg-purple-950/70 border-purple-700/80 text-purple-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle purple door openings & swing arcs"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-purple-400" />
          <span>Doors</span>
        </button>

        {/* 5. Kitchen Appliances */}
        <button
          onClick={() => setShowKitchenAppliances((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showKitchenAppliances
              ? 'bg-green-950/70 border-green-700/80 text-green-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle green kitchen appliances & counters"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-green-500" />
          <span>Kitchen Fixtures</span>
        </button>

        {/* 6. Bath Appliances */}
        <button
          onClick={() => setShowBathAppliances((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showBathAppliances
              ? 'bg-orange-950/70 border-orange-700/80 text-orange-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle orange bathroom sanitary fixtures"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-orange-500" />
          <span>Bath Fixtures</span>
        </button>

        {/* 7. Red Dimensions */}
        <button
          onClick={() => setShowDimensions((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showDimensions
              ? 'bg-rose-950/70 border-rose-700/80 text-rose-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle blueprint red dimension lines"
        >
          <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
          <span>Dimensions</span>
        </button>

        {/* 8. Labels */}
        <button
          onClick={() => setShowRoomLabels((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showRoomLabels
              ? 'bg-slate-800 border-slate-600 text-white font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle room name and finish text tags"
        >
          <span>🏷️ Labels</span>
        </button>

        {/* 9. Grid */}
        <button
          onClick={() => setShowGrid((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showGrid
              ? 'bg-slate-800 border-slate-600 text-white font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle 1-meter CAD grid"
        >
          <Grid className="w-3.5 h-3.5" />
          <span>Grid</span>
        </button>

        {/* 10. Items */}
        <button
          onClick={() => setShowItems((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showItems
              ? 'bg-amber-950/70 border-amber-700/80 text-amber-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle placed items"
        >
          <Sofa className="w-3.5 h-3.5" />
          <span>Items</span>
        </button>

        {/* The project's guides */}
        <button
          onClick={() => setShowGuides?.((p) => !p)}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
            showGuides
              ? 'bg-cyan-950/70 border-cyan-700/80 text-cyan-200 font-semibold'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
          }`}
          title="Show or hide the guides; add and edit them in the Guides tab"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Guides</span>
          {guideCount > 0 && <span className="font-mono text-[9px] opacity-80">{guideCount}</span>}
        </button>

        {/* 11. The trades' sheets, where the plan has them */}
        {electrical && (
          <button
            onClick={() => setShowElectrical?.((p) => !p)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
              showElectrical
                ? 'bg-yellow-950/70 border-yellow-700/80 text-yellow-200 font-semibold'
                : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
            }`}
            title={`Toggle the electrical sheet: ${electrical}`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Electrical</span>
          </button>
        )}
        {mechanical && (
          <button
            onClick={() => setShowMechanical?.((p) => !p)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
              showMechanical
                ? 'bg-teal-950/70 border-teal-700/80 text-teal-200 font-semibold'
                : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
            }`}
            title={`Toggle the mechanical sheet (water, drains, ventilation): ${mechanical}`}
          >
            <Droplets className="w-3.5 h-3.5" />
            <span>Mechanical</span>
          </button>
        )}
        {/* What the drawing's CAD layers hold that the plan has no other place for */}
        {structureCount > 0 && (
          <button
            onClick={() => setShowStructure?.((p) => !p)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-all ${
              showStructure
                ? 'bg-rose-950/70 border-rose-700/80 text-rose-200 font-semibold'
                : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle the beams, columns, drains and railings the drawing's CAD layers show"
            data-testid="layer-structure"
          >
            <span className="w-2.5 h-2.5 border border-dashed border-rose-300" />
            <span>Structure</span>
            <span className="font-mono text-[9px] opacity-80">{structureCount}</span>
          </button>
        )}
      </div>

      {/* Measurement Tool & Zoom Controls */}
      <div className="flex items-center gap-2">
        {setEditWalls && (
          <button
            onClick={() => setEditWalls((editing) => !editing)}
            className={`px-3 py-1 rounded-md border flex items-center gap-1.5 text-xs font-semibold transition-all ${
              editWalls
                ? 'bg-fuchsia-700 border-fuchsia-400 text-white shadow-md shadow-fuchsia-950 ring-1 ring-fuchsia-400'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
            }`}
            title="Move, change, remove or add the plan's walls"
            data-testid="edit-walls"
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>{editWalls ? 'Editing walls' : 'Edit walls'}</span>
          </button>
        )}
        {/* Tape Measure Button */}
        <button
          onClick={() => setMeasureMode((m) => !m)}
          className={`px-3 py-1 rounded-md border flex items-center gap-1.5 text-xs font-semibold transition-all ${
            measureMode
              ? 'bg-sky-600 border-sky-400 text-white shadow-md shadow-sky-950 ring-1 ring-sky-400'
              : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
          }`}
          title="Click two points to measure distance in meters"
        >
          <Ruler className="w-3.5 h-3.5" />
          <span>{measureMode ? 'Measuring...' : 'Measure Distance'}</span>
        </button>

        {/* Measure result readout badge */}
        {measureResult !== null && (
          <div className="px-2.5 py-1 rounded-md bg-sky-950 border border-sky-800 text-sky-200 font-mono font-bold text-xs flex items-center gap-1">
            <span>{measureResult.toFixed(3)} m</span>
            <span className="text-slate-400 font-normal">({(measureResult * 100).toFixed(1)} cm)</span>
          </div>
        )}

        <div className="h-4 w-[1px] bg-slate-800 mx-1" />

        {/* Zoom controls */}
        <div className="flex items-center bg-slate-800 rounded-md border border-slate-700 p-0.5">
          <button
            onClick={onZoomOut}
            className="p-1 text-slate-300 hover:text-white hover:bg-slate-700 rounded transition-colors"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-2 font-mono text-[11px] text-slate-300 min-w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={onZoomIn}
            className="p-1 text-slate-300 hover:text-white hover:bg-slate-700 rounded transition-colors"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={onResetView}
          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-700 rounded-md transition-colors"
          title="Reset View and Fit"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
