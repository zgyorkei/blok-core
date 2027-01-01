/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ceilingFor, withFlatHeight, withRoomHeight } from '../data/ceilings';
import { APARTMENT_DATA, BALCONY_ROOM_ID } from '../data/floorplanData';
import { isSamplePlan } from '../data/startingPlan';
import { CeilingHeights } from '../types/ceilings';
import { CeilingHeightField } from './CeilingHeightField';
import { formatTotals, itemsInRoom, sumPrices, usualCurrency } from '../data/itemGrouping';
import { RoomData } from '../types/floorplan';
import { Item } from '../types/items';
import { UseFlooringResult } from './hooks/useFlooring';
import { Surroundings } from '../types/surroundings';
import { Balustrade } from '../types/terrace';
import { SurroundingsPicker } from './SurroundingsPicker';
import { SunlightPicker } from './SunlightPicker';
import { BalustradeCard } from './BalustradeCard';
import { RoomFlooringCard } from './RoomFlooringCard';
import { inspectorCards } from './workspace/extensions';
import { RoomVisualiserModal } from './RoomVisualiserModal';
import { itemsBridge } from '../app/itemsBridge';
import { crossOriginFor } from './crossOriginFor';
import {
  DoorOpen,
  Sparkles,
  CheckCircle2,
  Sofa,
} from 'lucide-react';

/** What a finish the drawings write in Hungarian is, in English; others need no gloss. */
const FINISH_NOTES: Record<string, string> = {
  SPC: 'Stone Plastic Composite',
  'Fagyálló kerámia': 'Frost-resistant tile',
  kerámia: 'Glazed porcelain tile',
  'Fagyálló greslap': 'Glazed porcelain tile',
};

interface RoomInspectorProps {
  selectedRoom: RoomData | null;
  onSelectRoom: (room: RoomData | null) => void;
  items: Item[];
  flooring: UseFlooringResult;
  /** The terrace's outer edge, edited from the terrace's own page. */
  balustrade: Balustrade;
  onBalustradeChange: (next: Balustrade) => void;
  /** What lies outside, set from the overview. */
  surroundings: Surroundings;
  onSurroundingsChange: (next: Surroundings) => void;
  /** How high the rooms are: the flat's on the overview, a room's own on its page. */
  ceilings: CeilingHeights;
  onCeilingsChange: (next: CeilingHeights) => void;
}

export const RoomInspector: React.FC<RoomInspectorProps> = ({
  selectedRoom,
  onSelectRoom,
  items,
  flooring,
  balustrade,
  onBalustradeChange,
  surroundings,
  onSurroundingsChange,
  ceilings,
  onCeilingsChange,
}) => {
  // Declared before the early return below, so the hook order stays stable.
  const [showRenderPrompts, setShowRenderPrompts] = useState(false);
  const differing = Object.keys(ceilings.byRoom);
  const roomHeight = selectedRoom ? ceilingFor(ceilings, selectedRoom.id) : ceilings.height;
  const ownHeight = selectedRoom ? ceilings.byRoom[selectedRoom.id] !== undefined : false;

  if (!selectedRoom) {
    return (
      <div className="flex flex-col h-full bg-slate-900 border-l border-slate-800 p-5 overflow-y-auto text-slate-300">
        {/* Unit Header */}
        <div className="pb-4 border-b border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-semibold tracking-wider text-rose-400">
              FLOOR PLAN MODEL
            </span>
            <span className="text-xs text-slate-500 font-mono">CAD REV 1.0</span>
          </div>
          <h2 className="text-lg font-bold text-white mt-1">Structural Overview</h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            {isSamplePlan(APARTMENT_DATA)
              ? 'A made-up flat to try the app on. Derive your own from its plan documents.'
              : "Layout interpreted from the architect's drawings and their measurements."}
          </p>
        </div>

        {/* What lies outside the flat */}
        <div className="mt-4 p-3 rounded-lg bg-emerald-950/20 border border-emerald-900/50">
          <div className="text-[11px] text-emerald-300/90 uppercase tracking-wider font-mono mb-2">Surroundings</div>
          <SurroundingsPicker value={surroundings} onChange={onSurroundingsChange} />
        </div>

        {/* The sun and the sky, for the walkthrough, the stills and the prompts */}
        <div className="mt-3 p-3 rounded-lg bg-amber-950/20 border border-amber-900/50" data-testid="inspector-sunlight">
          <div className="text-[11px] text-amber-300/90 uppercase tracking-wider font-mono mb-2">Sunlight</div>
          <SunlightPicker value={surroundings.sunlight} onChange={(sunlight) => onSurroundingsChange({ ...surroundings, sunlight })} />
        </div>

        {/* Key Metrics Grid */}
        <div className="grid grid-cols-2 gap-3 my-4">
          <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Net Interior Area</div>
            <div className="text-xl font-bold text-white mt-1">
              {APARTMENT_DATA.netLivingArea} <span className="text-xs font-normal text-slate-400">m²</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {(APARTMENT_DATA.netLivingArea * 10.7639).toFixed(1)} sq ft
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
            <div className="text-[11px] text-rose-400 uppercase tracking-wider font-mono">Balcony (E1)</div>
            <div className="text-xl font-bold text-rose-300 mt-1">
              {APARTMENT_DATA.balconyArea} <span className="text-xs font-normal text-slate-400">m²</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {(APARTMENT_DATA.balconyArea * 10.7639).toFixed(1)} sq ft
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Gross Footprint</div>
            <div className="text-xl font-bold text-slate-200 mt-1">
              {APARTMENT_DATA.grossArea} <span className="text-xs font-normal text-slate-400">m²</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Includes exterior walls</div>
          </div>

          <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Ceiling Height</div>
            <div className="mt-1">
              <CeilingHeightField
                label="Ceiling height of the flat (m)"
                value={ceilings.height}
                onCommit={(metres) => onCeilingsChange(withFlatHeight(ceilings, metres))}
              />
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5" data-testid="ceilings-summary">
              {differing.length === 0
                ? `Clear height, every room${ceilings.height === APARTMENT_DATA.ceilingHeight ? ' (as drawn)' : ''}`
                : `Clear height · ${differing.length} ${differing.length === 1 ? 'room has' : 'rooms have'} their own`}
            </div>
          </div>
        </div>

        {/* Room Directory List */}
        <div className="mt-2">
          <div className="flex items-center justify-between text-xs text-slate-400 font-semibold mb-2">
            <span>ROOM SCHEDULE ({APARTMENT_DATA.rooms.length} SPACES)</span>
            <span className="text-[10px] text-slate-500">CLICK TO INSPECT</span>
          </div>

          <div className="space-y-1.5">
            {APARTMENT_DATA.rooms.map((room) => {
              const placed = itemsInRoom(items, room.id);
              const {totals, unpricedCount} = sumPrices(placed);
              const floor = flooring.get(room.id);
              const floorThumb = floor?.imageFile ? (itemsBridge()?.mediaUrl(floor.imageFile) ?? null) : null;

              return (
                <button
                  key={room.id}
                  onClick={() => onSelectRoom(room)}
                  className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-800/40 hover:bg-slate-800 border border-slate-800/80 hover:border-slate-700 text-left transition-all group"
                >
                  <div className="flex items-center gap-2.5">
                    {floorThumb ? (
                      <img
                        src={floorThumb}
                        crossOrigin={crossOriginFor(floorThumb)}
                        alt=""
                        title={`Flooring: ${floor?.name}`}
                        className="w-6 h-6 rounded object-cover border border-slate-600"
                      />
                    ) : (
                      <span className="w-6 h-6 rounded bg-slate-700/60 flex items-center justify-center font-mono text-xs font-bold text-rose-300 group-hover:bg-rose-950 group-hover:text-rose-200 transition-colors">
                        {room.code}
                      </span>
                    )}
                    <div>
                      <div className="text-xs font-semibold text-white group-hover:text-rose-200 transition-colors">
                        {room.name}
                      </div>
                      <div className="text-[10px] text-slate-400">{room.englishName}</div>
                      {placed.length > 0 && (
                        <div className="text-[10px] text-amber-300/90 flex items-center gap-1 mt-0.5">
                          <Sofa className="w-3 h-3" />
                          {placed.length} {placed.length === 1 ? 'item' : 'items'}
                          {unpricedCount > 0 && (
                            <span className="text-slate-500">({unpricedCount} unpriced)</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-slate-200">
                      {(room.statedArea || room.calculatedArea).toFixed(2)} m²
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">{room.floorFinish}</div>
                    {totals.length > 0 && (
                      <div className="text-[10px] font-semibold text-emerald-300 mt-0.5">
                        {formatTotals(totals)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Structural Legend Summary */}
        <div className="mt-6 pt-4 border-t border-slate-800 text-xs space-y-2">
          <div className="font-semibold text-slate-300">Image Layer Legend:</div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#dedbd2] border border-[#a8a398] inline-block" />
              <span>Grey/White: Room Area</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-black border border-slate-600 inline-block" />
              <span>Black: Solid Walls</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
              <span>Blue: Windows (4x)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-purple-400 inline-block" />
              <span>Purple: Doors (4x)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-green-500 inline-block" />
              <span>Green: Kitchen Fixed</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-orange-500 inline-block" />
              <span>Orange: Bath Fixed</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Room is selected
  const roomOpenings = APARTMENT_DATA.openings.filter(
    (op) =>
      op.roomId === selectedRoom.id ||
      selectedRoom.doors?.includes(op.id) ||
      selectedRoom.windows?.includes(op.id)
  );
  const roomAppliances = APARTMENT_DATA.appliances.filter((app) => app.roomId === selectedRoom.id);

  const roomItems = itemsInRoom(items, selectedRoom.id);
  const itemsCost = sumPrices(roomItems);
  const roomArea = selectedRoom.statedArea || selectedRoom.calculatedArea;
  const itemFootprint = roomItems.reduce(
    (sum, item) => sum + item.dimensions.width * item.dimensions.depth,
    0
  );

  return (
    <div className="flex flex-col h-full bg-slate-900 border-l border-slate-800 p-5 overflow-y-auto text-slate-300">
      {/* Header with back button */}
      <div className="pb-4 border-b border-slate-800">
        <div className="flex items-center justify-between">
          <button
            onClick={() => onSelectRoom(null)}
            className="text-xs text-rose-400 hover:text-rose-300 font-mono flex items-center gap-1"
          >
            ← ALL ROOMS
          </button>
          <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 font-mono text-xs font-bold border border-rose-800/60">
            ROOM {selectedRoom.code}
          </span>
        </div>
        <h2 className="text-xl font-bold text-white mt-2">{selectedRoom.name}</h2>
        <div className="text-xs text-slate-400 mt-0.5">{selectedRoom.englishName}</div>
      </div>

      {/* Turn the plan into prompts an image generator can work from */}
      <button
        onClick={() => setShowRenderPrompts(true)}
        className="mt-4 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-xs font-bold shadow-md shadow-violet-950/60 transition-colors"
      >
        <Sparkles className="w-4 h-4" />
        Visualise this room
      </button>
      <p className="text-[10px] text-slate-500 mt-1 text-center">
        3D walk-around, AI render, or copyable prompts — 8 views, 45° apart
      </p>

      <RoomVisualiserModal
        isOpen={showRenderPrompts}
        onClose={() => setShowRenderPrompts(false)}
        room={selectedRoom}
        items={roomItems}
        around={items}
        flooring={flooring.get(selectedRoom.id)}
        flooringByRoom={flooring.byRoom}
        balustrade={balustrade}
        ceilings={ceilings}
        surroundings={surroundings}
      />

      {selectedRoom.id === BALCONY_ROOM_ID && (
        <BalustradeCard balustrade={balustrade} onChange={onBalustradeChange} />
      )}

      {/* The app's cards for this room (a fitted kitchen, where it has one) */}
      {inspectorCards().map(({ id, Card }) => (
        <Card key={id} roomId={selectedRoom.id} />
      ))}

      {/* Flooring chosen for this room */}
      <RoomFlooringCard
        room={selectedRoom}
        flooring={flooring}
        fallbackCurrency={usualCurrency([
          ...items.map((item) => item.price),
          ...flooring.all().map((entry) => entry.price),
        ])}
      />

      {/* Items placed in this room */}
      <div className="mt-4 p-3 rounded-lg bg-amber-950/25 border border-amber-900/50">
        <div className="flex items-center justify-between">
          <div className="text-[11px] text-amber-300/90 uppercase tracking-wider font-mono flex items-center gap-1.5">
            <Sofa className="w-3.5 h-3.5" /> Items in this room
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            {roomItems.length} {roomItems.length === 1 ? 'ITEM' : 'ITEMS'}
          </span>
        </div>

        {roomItems.length === 0 ? (
          <div className="text-xs text-slate-500 mt-1.5">
            Nothing placed here yet. Add items in the Items tab and drag them in.
          </div>
        ) : (
          <>
            <div className="text-2xl font-bold text-white mt-1.5 leading-none">
              {itemsCost.totals.length > 0 ? formatTotals(itemsCost.totals) : '—'}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {itemsCost.unpricedCount > 0 && (
                <span className="text-amber-300/90">
                  excludes {itemsCost.unpricedCount} item
                  {itemsCost.unpricedCount === 1 ? '' : 's'} with no price ·{' '}
                </span>
              )}
              covers {itemFootprint.toFixed(2)} m² of {roomArea.toFixed(2)} m² floor (
              {Math.round((itemFootprint / roomArea) * 100)}%)
            </div>

            <div className="mt-2.5 space-y-1 border-t border-amber-900/40 pt-2">
              {roomItems.map((item) => (
                <div key={item.id} className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="text-slate-300 truncate">{item.name}</span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {item.price ? formatTotals([{currency: item.price.currency, amount: item.price.amount}]) : '—'}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Main Parameters */}
      <div className="grid grid-cols-2 gap-3 my-4">
        <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Net Floor Area</div>
          <div className="text-xl font-bold text-white mt-1">
            {(selectedRoom.statedArea || selectedRoom.calculatedArea).toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-400">m²</span>
          </div>
          {selectedRoom.statedArea && (
            <div className="text-[10px] text-rose-400 mt-0.5 font-mono">Blueprint specified area</div>
          )}
        </div>

        <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Perimeter</div>
          <div className="text-xl font-bold text-slate-200 mt-1">
            {selectedRoom.perimeter.toFixed(2)} <span className="text-xs font-normal text-slate-400">m</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Total wall base length</div>
        </div>

        <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Floor Finish</div>
          <div className="text-sm font-bold text-rose-300 mt-1">{selectedRoom.floorFinish}</div>
          {FINISH_NOTES[selectedRoom.floorFinish] && (
            <div className="text-[10px] text-slate-500 mt-0.5">{FINISH_NOTES[selectedRoom.floorFinish]}</div>
          )}
        </div>

        {selectedRoom.id !== BALCONY_ROOM_ID && (
          <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Ceiling Height</div>
            <div className="mt-1">
              <CeilingHeightField
                label="Ceiling height of this room (m)"
                value={roomHeight}
                onCommit={(metres) => onCeilingsChange(withRoomHeight(ceilings, selectedRoom.id, metres))}
              />
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {ownHeight ? (
                <button
                  onClick={() => onCeilingsChange(withRoomHeight(ceilings, selectedRoom.id, null))}
                  className="text-rose-300 hover:text-rose-200"
                >
                  Own height · back to the flat&apos;s {ceilings.height.toFixed(2)} m
                </button>
              ) : (
                'Same as the flat'
              )}
            </div>
          </div>
        )}

        <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-800">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Air Volume</div>
          <div className="text-xl font-bold text-slate-200 mt-1">
            {selectedRoom.id === BALCONY_ROOM_ID
              ? '—'
              : ((selectedRoom.statedArea || selectedRoom.calculatedArea) * roomHeight).toFixed(1)}{' '}
            <span className="text-xs font-normal text-slate-400">m³</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {selectedRoom.id === BALCONY_ROOM_ID ? 'Open to the sky' : `H = ${roomHeight.toFixed(2)} m`}
          </div>
        </div>
      </div>

      {/* Description */}
      <div className="mb-4 p-3 rounded-lg bg-slate-800/40 border border-slate-800 text-xs leading-relaxed text-slate-300">
        {selectedRoom.description}
      </div>

      {/* Features checklist */}
      <div className="mb-4">
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono mb-2">
          Key Features & Layout
        </div>
        <div className="space-y-1.5">
          {selectedRoom.features.map((feat, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-slate-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>{feat}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Openings (Windows and Doors) */}
      {roomOpenings.length > 0 && (
        <div className="mb-4">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono mb-2">
            Openings & Access ({roomOpenings.length})
          </div>
          <div className="space-y-2">
            {roomOpenings.map((op) => (
              <div
                key={op.id}
                className="p-2.5 rounded-lg bg-slate-800/50 border border-slate-800 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  {op.type === 'window' ? (
                    <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 shrink-0" />
                  ) : (
                    <DoorOpen className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-200">{op.label}</div>
                    <div className="text-[10px] text-slate-500">
                      Width: {op.width.toFixed(2)}m {op.height ? `· Height: ${op.height.toFixed(2)}m` : ''}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fixed Appliances if any */}
      {roomAppliances.length > 0 && (
        <div className="mb-4">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono mb-2">
            Fixed Appliances & Utilities
          </div>
          <div className="space-y-2">
            {roomAppliances.map((app) => (
              <div
                key={app.id}
                className="p-2.5 rounded-lg bg-slate-800/50 border border-slate-800 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-sm ${
                        app.outlineColor === 'green' ? 'bg-green-500' : 'bg-orange-500'
                      }`}
                    />
                    <span className="font-bold text-white">{app.name}</span>
                  </div>
                  {app.details?.elevation && (
                    <span className="px-1.5 py-0.5 rounded bg-orange-950 text-orange-300 font-mono text-[10px]">
                      {app.details.elevation}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-normal">{app.details?.notes}</p>
                {app.details?.subElements && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {app.details.subElements.map((sub, sIdx) => (
                      <span
                        key={sIdx}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 font-mono"
                      >
                        {sub}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CAD Boundary Vertices (Coordinates in meters) */}
      <div className="mt-2 pt-3 border-t border-slate-800">
        <div className="flex items-center justify-between text-xs text-slate-400 font-semibold mb-2">
          <span>POLYGON VERTICES (METERS)</span>
          <span className="font-mono text-[10px] text-slate-500">{selectedRoom.polygon.length} PTS</span>
        </div>
        <div className="max-h-36 overflow-y-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-400 space-y-1 border border-slate-800">
          {selectedRoom.polygon.map((pt, i) => (
            <div key={i} className="flex justify-between hover:text-white">
              <span>P{i + 1}:</span>
              <span>
                X: {pt.x >= 0 ? ` ${pt.x.toFixed(2)}` : pt.x.toFixed(2)}m · Y:{' '}
                {pt.y >= 0 ? ` ${pt.y.toFixed(2)}` : pt.y.toFixed(2)}m
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
