/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A project read as a planning app's page reads it, for an MCP server in an
 * app's main process: the app re-exports it from its own core with its tools
 * and its registrations, and bundles that for the server, so an assistant is
 * told what the window would show. A project read as the workspace reads it,
 * its rooms and items with their prices and totals; an item made, and a
 * change applied, as the Items panel does it; and the prompts a render of a
 * room is asked with.
 */

import {parseProjectDocument, summarizeProject} from '../projects/format';
import {APARTMENT_DATA, findRoomAt, setActivePlan} from '../data/floorplanData';
import {withWalls} from '../data/wallEdits';
import {planWithParts} from '../projects/parts';
import {formatTotals, groupItemsByRoom, parsePrice, sumPrices} from '../data/itemGrouping';
import {classifyItem, getCategory, resolveDimensions} from '../data/itemCategories';
import {buildDollhousePrompt, buildRenderPrompts, referencesToSend} from '../data/renderPrompt';
import {applyItemChange, ItemChange} from './changes';
import {collectedFromOffer, sourcingFrom} from '../data/offers';
import {allFrom, clashes, describePush, matchItems, planKey, rekey, shownPieces, takeFromB} from '../data/compare';
export {projectFromSample} from '../data/samples';
import {itemFromCollected, itemFromManual} from '../ui/hooks/useItems';
import {CollectedProduct, Item, ItemCategory, ItemDimensions, ItemMode} from '../types/items';
import {ProjectDocument} from '../types/project';


export {applyItemChange, classifyItem, collectedFromOffer, formatTotals, getCategory, parsePrice, resolveDimensions, sourcingFrom, summarizeProject};
export type {ItemChange};

/** Where a room's label stands, a spot inside it to put a piece; null for a room the plan does not have. */
export function roomPoint(roomId: string): {x: number; y: number} | null {
  const room = APARTMENT_DATA.rooms.find((entry) => entry.id === roomId || entry.code === roomId);
  return room ? {...room.labelPosition} : null;
}

export const roomIds = () => APARTMENT_DATA.rooms.map((room) => room.id);

/** A project's plan as the app draws it: its kitchen as the project arranges it, its walls as changed. */
const planNow = (document: ProjectDocument) => withWalls(planWithParts(document.plan, document), document.editedWalls);

/** A stored project read as the app reads it, its plan made the one rooms are looked up in. Throws, saying why, for one it cannot open. */
export function openProject(raw: unknown, id: string): ProjectDocument {
  const parsed = parseProjectDocument(raw, id);
  if (!parsed.ok) throw new Error(`${parsed.name ?? id}: ${parsed.message}`);
  setActivePlan(planNow(parsed.document));
  return parsed.document;
}

const round = (value: number, places = 3) => Number(value.toFixed(places));

/** An item as an assistant is told of it. */
export function itemView(item: Item) {
  const room = findRoomAt(item.placement);
  return {
    id: item.id,
    groupId: item.groupId,
    name: item.name,
    category: item.category,
    type: getCategory(item.category).label,
    room: room ? {id: room.id, name: room.englishName || room.name} : null,
    size: {width: item.dimensions.width, depth: item.dimensions.depth, height: item.dimensions.height ?? null, estimated: item.dimensionsEstimated},
    placement: item.placement,
    price: item.price ?? null,
    priceSource: item.priceSource ?? null,
    url: item.url || null,
    hidden: item.hidden === true,
    ...(item.notes ? {notes: item.notes} : {}),
    ...(item.plant ? {plant: item.plant.latin} : {}),
    ...(item.design ? {design: {design_id: item.design.id, version: item.design.version}} : {}),
    ...(item.sourcing
      ? {sourcing: {query: item.sourcing.query, vendor: item.sourcing.chosen.vendor, net: item.sourcing.chosen.net, gross: item.sourcing.chosen.gross, currency: item.sourcing.chosen.currency, others: item.sourcing.others.length}}
      : {}),
  };
}

/** A project as an assistant is told of it: its plan's rooms, its items by room with their subtotals, its total. */
export function projectView(document: ProjectDocument) {
  const summary = summarizeProject(document);
  const overall = sumPrices(document.items);
  return {
    id: document.id,
    name: document.name,
    itemMode: document.itemMode,
    updatedAt: document.updatedAt,
    plan: {
      label: summary.planLabel,
      netArea: summary.netArea,
      rooms: APARTMENT_DATA.rooms.map((room) => ({id: room.id, code: room.code, name: room.englishName || room.name, area: round(room.statedArea ?? room.calculatedArea, 2), floorFinish: room.floorFinish})),
    },
    vendorChoice: document.vendorChoice,
    total: {text: formatTotals(overall.totals), totals: overall.totals, unpriced: overall.unpricedCount},
    rooms: groupItemsByRoom(document.items).map((group) => ({
      room: group.room ? {id: group.room.id, name: group.room.englishName || group.room.name} : null,
      subtotal: formatTotals(group.totals),
      items: group.items.map((item) => item.id),
    })),
    items: document.items.map(itemView),
  };
}

/** A new item off a product page, or entered by hand, staged as the panel stages one. */
export function newItem(
  from: {collected: CollectedProduct} | {manual: {name: string; dimensions: ItemDimensions; category?: ItemCategory; url?: string}},
  mode: ItemMode,
  current: Item[],
): Item {
  return 'collected' in from ? itemFromCollected(from.collected, mode, current) : itemFromManual(from.manual, mode, current);
}

/**
 * Switch & check for an assistant: two projects on one floor plan, their
 * pieces paired as the window pairs them, those of only one, and what would
 * not fit if the other's were all brought in, with what would have to move.
 */
export function compareProjects(a: ProjectDocument, b: ProjectDocument) {
  if (planKey(a.plan.rooms) !== planKey(b.plan.rooms)) throw new Error(`${a.name} and ${b.name} are not on the same floor plan.`);
  setActivePlan(planNow(a));
  const bItems = rekey(b.items);
  const comparison = matchItems(a.items, bItems);
  const plain = (id: string) => id.replace(/^b:/, '');
  const brief = (item: Item) => ({id: plain(item.id), name: item.name, type: getCategory(item.category).label, price: item.price ?? null, room: findRoomAt(item.placement)?.englishName ?? null});
  const found = clashes(shownPieces(comparison, allFrom(comparison, 'b')).concat(comparison.onlyA.map((item) => ({item, from: 'a' as const, pair: null}))));
  return {
    a: {id: a.id, name: a.name, total: formatTotals(sumPrices(a.items).totals)},
    b: {id: b.id, name: b.name, total: formatTotals(sumPrices(b.items).totals)},
    toSwitch: comparison.pairs.filter((pair) => !pair.same).map((pair) => ({a: brief(pair.a), b: brief(pair.b)})),
    same: comparison.pairs.filter((pair) => pair.same).length,
    onlyA: comparison.onlyA.map(brief),
    onlyB: comparison.onlyB.map(brief),
    wouldNotFit: found.map((clash) => ({
      bPiece: brief(clash.shown.item),
      aPiece: brief(clash.other.item),
      move: `To have both, move ${clash.other.item.name} ${describePush(clash.push)}, or ${clash.shown.item.name} as far the other way.`,
    })),
  };
}

/** Which of this project's pieces go, and which copies of the other's come in, to bring these of the other's over. */
export function takePlan(a: ProjectDocument, b: ProjectDocument, ids: string[]) {
  if (planKey(a.plan.rooms) !== planKey(b.plan.rooms)) throw new Error(`${a.name} and ${b.name} are not on the same floor plan.`);
  setActivePlan(planNow(a));
  const bItems = rekey(b.items);
  const taken = ids.map((id) => bItems.find((item) => item.id === `b:${id}`) ?? (() => { throw new Error(`${b.name} has no item ${id}.`); })());
  return takeFromB(matchItems(a.items, bItems), bItems, taken, () => globalThis.crypto.randomUUID());
}

/** The prompts a render of one room is asked with, its eight views, or of the whole flat from above. */
export function renderPrompts(document: ProjectDocument, roomId: string | null, view?: {azimuth?: number; elevation?: number}) {
  if (!roomId) {
    const {prompt, referenceImages} = buildDollhousePrompt(document.items, document.flooring, view?.azimuth ?? 35, view?.elevation ?? 55, document.balustrade, document.surroundings, document.ceilings);
    return {kind: 'dollhouse', prompts: [{label: 'from above', prompt}], references: referencesToSend(referenceImages)};
  }
  const room = APARTMENT_DATA.rooms.find((entry) => entry.id === roomId || entry.code === roomId);
  if (!room) throw new Error(`The plan has no room ${roomId}; its rooms are ${APARTMENT_DATA.rooms.map((entry) => entry.id).join(', ')}.`);
  const inRoom = document.items.filter((item) => findRoomAt(item.placement)?.id === room.id);
  const set = buildRenderPrompts(room, inRoom, document.flooring[room.id] ?? null, document.balustrade, document.surroundings, document.ceilings, document.items);
  return {
    kind: 'room',
    room: {id: room.id, name: room.englishName || room.name},
    cameraAt: set.cameraAt,
    prompts: set.views.map((view) => ({label: view.headingLabel, degrees: view.headingDegrees, wallAhead: view.wallAhead, prompt: view.prompt})),
    // The pictures sent with a render, from the media folder, as the visualiser sends them.
    references: referencesToSend(set.views[0]?.referenceImages ?? []),
    describedByName: set.describedByName,
  };
}
