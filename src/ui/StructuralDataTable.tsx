/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { APARTMENT_DATA } from '../data/floorplanData';
import { ceilingFor, describeCeilings } from '../data/ceilings';
import { CeilingHeights } from '../types/ceilings';
import { Download, Table, Check, ExternalLink, ShieldCheck, AlertTriangle } from 'lucide-react';

/** How far a drawn dimension line may differ from its figure and still agree. */
const DIMENSION_TOLERANCE = 0.005;

export const StructuralDataTable: React.FC<{ ceilings: CeilingHeights }> = ({ ceilings }) => {
  const [activeTab, setActiveTab] = useState<'rooms' | 'walls' | 'openings' | 'appliances' | 'audit'>('rooms');
  // Each figure against the length of the line it labels, as drawn.
  const audit = APARTMENT_DATA.dimensions.map((dim) => {
    const drawn = Math.hypot(dim.p2.x - dim.p1.x, dim.p2.y - dim.p1.y);
    return { dim, drawn, agrees: Math.abs(drawn - dim.value) <= DIMENSION_TOLERANCE };
  });
  const agreeing = audit.filter((row) => row.agrees).length;

  return (
    <div className="w-full h-full bg-slate-950 p-6 overflow-y-auto text-slate-300">
      {/* Title & Tabs */}
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-slate-800 gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-rose-400 bg-rose-950/80 px-2 py-0.5 rounded border border-rose-900/60">
                FLOOR PLAN SCHEDULES
              </span>
              <span className="text-xs text-slate-500 font-mono">STRUCTURAL SCHEDULES & CAD MATRICES</span>
            </div>
            <h1 className="text-2xl font-bold text-white mt-1">Parametric Architectural Data</h1>
            <p className="text-xs text-slate-400 mt-1">
              Extracted wall dimensions, room boundaries, structural thicknesses, and fixture parameters.
            </p>
          </div>

          {/* Tab buttons */}
          <div className="flex items-center p-1 bg-slate-900 border border-slate-800 rounded-lg text-xs font-medium">
            <button
              onClick={() => setActiveTab('rooms')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeTab === 'rooms' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Rooms ({APARTMENT_DATA.rooms.length})
            </button>
            <button
              onClick={() => setActiveTab('walls')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeTab === 'walls' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Walls ({APARTMENT_DATA.walls.length})
            </button>
            <button
              onClick={() => setActiveTab('openings')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeTab === 'openings' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Doors & Windows ({APARTMENT_DATA.openings.length})
            </button>
            <button
              onClick={() => setActiveTab('appliances')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeTab === 'appliances' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Appliances ({APARTMENT_DATA.appliances.length})
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-1.5 rounded transition-colors ${
                activeTab === 'audit' ? 'bg-rose-900/60 text-rose-200 font-semibold border border-rose-800/60' : 'text-slate-400 hover:text-white'
              }`}
            >
              Dimension Audit ({APARTMENT_DATA.dimensions.length})
            </button>
          </div>
        </div>

        {/* TAB 1: ROOMS SCHEDULE */}
        {activeTab === 'rooms' && (
          <div className="mt-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400 font-mono">TOTAL NET LIVING AREA</div>
                <div className="text-2xl font-bold text-white mt-1">58.40 m²</div>
                <div className="text-xs text-slate-500 mt-1">Interior heated area</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-xs text-rose-400 font-mono">BALCONY TERRACE (E1)</div>
                <div className="text-2xl font-bold text-rose-300 mt-1">14.85 m²</div>
                <div className="text-xs text-slate-500 mt-1">L-shaped wrap-around</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400 font-mono">GROSS PLAN FOOTPRINT</div>
                <div className="text-2xl font-bold text-slate-200 mt-1">84.80 m²</div>
                <div className="text-xs text-slate-500 mt-1">With structural walls</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400 font-mono">STANDARD CEILING HEIGHT</div>
                <div className="text-2xl font-bold text-slate-200 mt-1">{ceilings.height.toFixed(2)} m</div>
                <div className="text-xs text-slate-500 mt-1">
                  {Object.keys(ceilings.byRoom).length ? describeCeilings(ceilings) : 'Clear room height'}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-800/80 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Room Name (Hungarian / EN)</th>
                    <th className="py-3 px-4">Floor Finish</th>
                    <th className="py-3 px-4 text-right">Net Area (m²)</th>
                    <th className="py-3 px-4 text-right">Area (sq ft)</th>
                    <th className="py-3 px-4 text-right">Perimeter (m)</th>
                    <th className="py-3 px-4 text-right">Volume (m³)</th>
                    <th className="py-3 px-4">Key Features</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-sans">
                  {APARTMENT_DATA.rooms.map((room) => {
                    const area = room.statedArea || room.calculatedArea;
                    return (
                      <tr key={room.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-rose-400">{room.code}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white">{room.name}</div>
                          <div className="text-[11px] text-slate-400">{room.englishName}</div>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                            {room.floorFinish}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-right text-white">
                          {area.toFixed(2)}
                          {room.statedArea && (
                            <span className="ml-1 text-[10px] text-rose-400" title="Blueprint certified">
                              *
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-slate-400">
                          {(area * 10.7639).toFixed(1)}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-slate-300">
                          {room.perimeter.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-slate-400">
                          {(area * ceilingFor(ceilings, room.id)).toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-400">
                          {room.features[0]}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              * Stated areas are as the plan labels them; calculated areas are measured from the room outlines.
            </div>
          </div>
        )}

        {/* TAB 2: WALL SCHEDULE */}
        {activeTab === 'walls' && (
          <div className="mt-6 space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-800/80 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Wall ID</th>
                    <th className="py-3 px-4">Classification</th>
                    <th className="py-3 px-4">Load-Bearing</th>
                    <th className="py-3 px-4 text-right">Thickness</th>
                    <th className="py-3 px-4">Coordinates (Start → End)</th>
                    <th className="py-3 px-4 text-right">Length (m)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-sans">
                  {APARTMENT_DATA.walls.map((w) => {
                    const dx = w.end.x - w.start.x;
                    const dy = w.end.y - w.start.y;
                    const length = Math.sqrt(dx * dx + dy * dy);

                    return (
                      <tr key={w.id} className="hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-slate-300">{w.id}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                              w.type === 'exterior'
                                ? 'bg-red-950 text-red-300 border border-red-800'
                                : w.type === 'party_wall'
                                ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                : w.type === 'interior_partition'
                                ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {w.type.replace('_', ' ').toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          {w.isLoadBearing ? (
                            <span className="text-emerald-400 font-bold">YES (Structural)</span>
                          ) : (
                            <span className="text-slate-500">NO</span>
                          )}
                          {w.typedBy === 'layer' && w.layer && (
                            <div className="text-[9px] text-slate-500 mt-0.5" title={w.layer}>
                              by its layer, {w.layer.split('|')[0].trim()}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-white">
                          {(w.thickness * 100).toFixed(0)} cm
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400">
                          ({w.start.x.toFixed(2)}, {w.start.y.toFixed(2)}) → ({w.end.x.toFixed(2)},{' '}
                          {w.end.y.toFixed(2)})
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-white">{length.toFixed(2)} m</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: OPENINGS SCHEDULE */}
        {activeTab === 'openings' && (
          <div className="mt-6 space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-800/80 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Opening ID</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Label & Location</th>
                    <th className="py-3 px-4 text-right">Width (m)</th>
                    <th className="py-3 px-4 text-right">Height (m)</th>
                    <th className="py-3 px-4 text-right">Sill Height</th>
                    <th className="py-3 px-4">Swing / Glazing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {APARTMENT_DATA.openings.map((op) => (
                    <tr key={op.id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-slate-300">{op.id}</td>
                      <td className="py-3 px-4 font-mono">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] ${
                            op.type === 'window'
                              ? 'bg-sky-950 text-sky-300 border border-sky-800'
                              : 'bg-purple-950 text-purple-300 border border-purple-800'
                          }`}
                        >
                          {op.type.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-white">{op.label}</td>
                      <td className="py-3 px-4 font-mono text-right font-bold text-white">
                        {op.width.toFixed(2)} m
                      </td>
                      <td className="py-3 px-4 font-mono text-right text-slate-300">
                        {op.height ? `${op.height.toFixed(2)} m` : 'Full ceiling'}
                      </td>
                      <td className="py-3 px-4 font-mono text-right text-slate-400">
                        {op.sillHeight !== undefined ? `${op.sillHeight.toFixed(2)} m` : '0.00 m'}
                      </td>
                      <td className="py-3 px-4 text-slate-400 font-mono text-[11px]">
                        {op.swingDirection ? op.swingDirection.replace('_', ' ') : 'Double-glazed thermal unit'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: APPLIANCES SCHEDULE */}
        {activeTab === 'appliances' && (
          <div className="mt-6 space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-800/80 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Fixture Name</th>
                    <th className="py-3 px-4">Room Zone</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Dimensions (W × L)</th>
                    <th className="py-3 px-4">Elevation / Mounting</th>
                    <th className="py-3 px-4">Technical Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {APARTMENT_DATA.appliances.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-white">{app.name}</td>
                      <td className="py-3 px-4 font-mono text-slate-300 uppercase">{app.room}</td>
                      <td className="py-3 px-4 font-mono">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] ${
                            app.outlineColor === 'green'
                              ? 'bg-green-950 text-green-300 border border-green-800'
                              : 'bg-orange-950 text-orange-300 border border-orange-800'
                          }`}
                        >
                          {app.type.replace('_', ' ').toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-right font-bold text-white">
                        {app.width.toFixed(2)}m × {app.height.toFixed(2)}m
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300">
                        {app.details?.elevation || 'Floor mounted standard'}
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px]">
                        {app.details?.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: DIMENSION AUDIT */}
        {activeTab === 'audit' && (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
              <div>
                <div className="font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  Blueprint Dimensional Consistency Verification
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {`The ${audit.length} dimension strings read from the drawing, each figure checked against the length of its line as drawn.`}
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded font-mono text-xs font-bold border ${
                  agreeing === audit.length
                    ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                    : 'bg-amber-950 text-amber-300 border-amber-800'
                }`}
              >
                {agreeing} / {audit.length} AGREE
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-800/80 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Annotation ID</th>
                    <th className="py-3 px-4">Room</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Blueprint Callout</th>
                    <th className="py-3 px-4 text-right">CAD Vector Value</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {audit.map(({ dim, drawn, agrees }) => (
                    <tr key={dim.id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-slate-400">{dim.id}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">
                        {dim.roomId?.replace('_', ' ').toUpperCase()}
                      </td>
                      <td className="py-3 px-4 font-semibold text-white">{dim.description}</td>
                      <td className="py-3 px-4 font-mono font-bold text-right text-rose-400">
                        {dim.formattedValue} m
                      </td>
                      <td className={`py-3 px-4 font-mono text-right ${agrees ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {drawn.toFixed(3)} m
                      </td>
                      <td className="py-3 px-4 text-center">
                        {agrees ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400 font-semibold">
                            <Check className="w-3.5 h-3.5" /> EXACT
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" /> OFF {Math.round(Math.abs(drawn - dim.value) * 100)} CM
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
