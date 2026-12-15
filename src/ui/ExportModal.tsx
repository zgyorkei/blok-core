/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { APARTMENT_DATA, findRoomAt } from '../data/floorplanData';
import { formatTotals, groupItemsByRoom, sumPrices } from '../data/itemGrouping';
import { describeSurroundings, environmentById, surroundingsElevation } from '../data/environments';
import { ceilingFor, describeCeilings } from '../data/ceilings';
import { CeilingHeights } from '../types/ceilings';
import { balustradeTop, describeBalustrade } from '../data/terrace';
import { Item } from '../types/items';
import { RoomFlooring } from '../types/flooring';
import { Surroundings } from '../types/surroundings';
import { Balustrade } from '../types/terrace';
import { Download, Copy, Check, X, Code, FileCode } from 'lucide-react';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
  flooring: RoomFlooring[];
  balustrade: Balustrade;
  surroundings: Surroundings;
  ceilings: CeilingHeights;
}

export const ExportModal: React.FC<ExportModalProps> = ({ isOpen, onClose, items, flooring, balustrade, surroundings, ceilings }) => {
  const [copied, setCopied] = useState(false);
  const [exportFormat, setExportFormat] = useState<'json' | 'summary'>('json');

  if (!isOpen) return null;

  // The items ride along with the architecture: the placements and the
  // product image links are what a downstream room render needs. Each item
  // carries the room it stands in, and the per-room costs are rolled up.
  const groups = groupItemsByRoom(items);

  const jsonString = JSON.stringify(
    {
      ...APARTMENT_DATA,
      // The project's, which may differ from the drawing's.
      ceilingHeight: ceilings.height,
      ceilingHeightByRoom: Object.fromEntries(APARTMENT_DATA.rooms.map((room) => [room.id, ceilingFor(ceilings, room.id)])),
      items: items.map((item) => ({
        ...item,
        roomId: findRoomAt(item.placement)?.id ?? null,
      })),
      // Keyed by room so a consumer can look up a floor directly; the tile
      // image link travels with it.
      flooringByRoom: Object.fromEntries(flooring.map((entry) => [entry.roomId, entry])),
      terraceBalustrade: { ...balustrade, topHeight: balustradeTop(balustrade) },
      surroundings: {
        ...surroundings,
        label: environmentById(surroundings.environment)?.label ?? null,
        elevation: surroundingsElevation(surroundings),
      },
      itemsByRoom: groups.map((group) => ({
        roomId: group.room?.id ?? null,
        roomCode: group.room?.code ?? null,
        roomName: group.room?.name ?? 'Not in a room',
        itemCount: group.items.length,
        itemIds: group.items.map((item) => item.id),
        totals: group.totals,
        unpricedCount: group.unpricedCount,
      })),
    },
    null,
    2
  );

  const textSummary = `=====================================================
ARCHITECTURAL DATA SHEET
=====================================================
Gross Plan Footprint: ${APARTMENT_DATA.grossArea} m²
Net Usable Living Area: ${APARTMENT_DATA.netLivingArea} m²
Balcony Area (E1): ${APARTMENT_DATA.balconyArea} m²
Terrace Edge: ${describeBalustrade(balustrade)}
Surroundings: ${describeSurroundings(surroundings) ?? 'none set'}
Ceiling Height: ${describeCeilings(ceilings)}

ROOM SCHEDULE:
-----------------------------------------------------
${APARTMENT_DATA.rooms
  .map(
    (r) =>
      `• [${r.code}] ${r.name} (${r.englishName}): ${(r.statedArea || r.calculatedArea).toFixed(
        2
      )} m² | Floor: ${r.floorFinish} | Perimeter: ${r.perimeter.toFixed(2)} m`
  )
  .join('\n')}

APERTURES (DOORS & WINDOWS):
-----------------------------------------------------
${APARTMENT_DATA.openings
  .map((o) => `• ${o.type.toUpperCase()}: ${o.label} (Width: ${o.width.toFixed(2)}m)`)
  .join('\n')}

FIXED UTILITIES & APPLIANCES:
-----------------------------------------------------
${APARTMENT_DATA.appliances
  .map((a) => `• [${a.room.toUpperCase()}] ${a.name}: ${a.width.toFixed(2)}m x ${a.height.toFixed(2)}m`)
  .join('\n')}

FLOORING BY ROOM:
-----------------------------------------------------
${
  flooring.length === 0
    ? '• none selected'
    : flooring
        .map((f) => {
          const room = APARTMENT_DATA.rooms.find((r) => r.id === f.roomId);
          return (
            `• [${room?.code ?? '??'}] ${room?.name ?? f.roomId}: ${f.name}\n` +
            (f.price ? `    Price: ${f.price.amount} ${f.price.currency ?? ''}\n` : '') +
            (f.url ? `    Source: ${f.url}\n` : '') +
            `    Image: ${f.imageUrl ?? 'none'}`
          );
        })
        .join('\n')
}

ITEMS BY ROOM (${items.length} ${items.length === 1 ? 'ITEM' : 'ITEMS'}):
-----------------------------------------------------
${
  groups.length === 0
    ? '• none placed'
    : groups
        .map((group) => {
          const heading = group.room
            ? `[${group.room.code}] ${group.room.name} (${group.room.englishName})`
            : 'NOT IN A ROOM';
          const subtotal = formatTotals(group.totals) ?? 'no priced items';
          const caveat = group.unpricedCount > 0 ? ` (excludes ${group.unpricedCount} unpriced)` : '';

          return (
            `\n${heading} — ${group.items.length} item${group.items.length === 1 ? '' : 's'}, ` +
            `subtotal ${subtotal}${caveat}\n` +
            group.items
              .map(
                (f) =>
                  `  • ${f.name}\n` +
                  `      Footprint: ${f.dimensions.width.toFixed(2)} x ${f.dimensions.depth.toFixed(2)}${
                    f.dimensions.height ? ` x ${f.dimensions.height.toFixed(2)}` : ''
                  } m${f.dimensionsEstimated ? ' (estimated)' : ''}\n` +
                  `      Placed at: ${f.placement.x.toFixed(2)}, ${f.placement.y.toFixed(2)} m @ ${Math.round(
                    f.placement.rotation
                  )}°\n` +
                  (f.price ? `      Price: ${f.price.amount} ${f.price.currency ?? ''}\n` : '') +
                  (f.url ? `      Source: ${f.url}\n` : '') +
                  (f.imageUrl ? `      Image: ${f.imageUrl}` : '      Image: none')
              )
              .join('\n')
          );
        })
        .join('\n')
}

GRAND TOTAL: ${formatTotals(sumPrices(items).totals) ?? 'no priced items'}${
    sumPrices(items).unpricedCount > 0
      ? ` (excludes ${sumPrices(items).unpricedCount} unpriced)`
      : ''
  }
=====================================================`;

  const currentContent = exportFormat === 'json' ? jsonString : textSummary;

  const handleCopy = () => {
    navigator.clipboard.writeText(currentContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const filename =
      exportFormat === 'json' ? 'floorplan_model.json' : 'floorplan_schedule.txt';
    const blob = new Blob([currentContent], {
      type: exportFormat === 'json' ? 'application/json' : 'text/plain',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <FileCode className="w-5 h-5 text-rose-400" />
            <h3 className="font-bold text-white text-base">Export Architectural Floor Plan Model</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Format Selector Bar */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-950 border-b border-slate-800 text-xs">
          <div className="flex items-center gap-1.5 p-1 bg-slate-900 rounded-lg border border-slate-800">
            <button
              onClick={() => setExportFormat('json')}
              className={`px-3 py-1 rounded transition-colors ${
                exportFormat === 'json' ? 'bg-rose-950 text-rose-300 font-bold border border-rose-800/80' : 'text-slate-400 hover:text-white'
              }`}
            >
              Parametric JSON Model (CAD Ready)
            </button>
            <button
              onClick={() => setExportFormat('summary')}
              className={`px-3 py-1 rounded transition-colors ${
                exportFormat === 'summary' ? 'bg-rose-950 text-rose-300 font-bold border border-rose-800/80' : 'text-slate-400 hover:text-white'
              }`}
            >
              Architectural Text Schedule
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors text-xs font-semibold"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors text-xs font-bold shadow-lg shadow-rose-950"
            >
              <Download className="w-3.5 h-3.5" />
              Download File
            </button>
          </div>
        </div>

        {/* Code Content Viewport */}
        <div className="flex-1 p-4 overflow-y-auto font-mono text-xs text-slate-300 bg-slate-950">
          <pre className="whitespace-pre-wrap">{currentContent}</pre>
        </div>

        {/* Footer info */}
        <div className="p-3 border-t border-slate-800 bg-slate-900/60 text-[11px] text-slate-400 flex items-center justify-between">
          <span>Schema: Exact coordinates in meters (X, Y) with closed polygons and wall thicknesses.</span>
          <span className="font-mono text-slate-500">BLOKAI-GEO-SPEC</span>
        </div>
      </div>
    </div>
  );
};
