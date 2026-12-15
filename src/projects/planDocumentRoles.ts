/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What each page of the plan documents is taken as, suggested from what the
 * tool found on it and checked before anything is derived: one floor plan
 * sheet, the flat on it, and for every electrical or mechanical sheet the
 * architectural page of its own set, which its work is told apart from.
 */

import {DeriveRequest, PageRole, PickedDocument, PlanDocumentPage, PreparedPage, TradeLayer} from '../types/planDocuments';

/**
 * Whether a floor plan sheet must be made ready by hand before it is derived
 * from, and how: a picture with no text is traced as a scan; a drawing whose
 * walls are not in the pens the tool reads, or with no flat labelled the way
 * it finds one, has its lines said what they are.
 */
export function needsPreparing(page: PlanDocumentPage): 'vector' | 'scan' | null {
  if (page.textSpans === 0) return 'scan';
  if (!page.knownStyles || page.flats.length === 0) return 'vector';
  return null;
}

/** By document id, then page number. */
export type PageRoles = Record<string, Record<number, PageRole>>;

const usable = (doc: PickedDocument): doc is PickedDocument & {pages: PlanDocumentPage[]} => !doc.error && Array.isArray(doc.pages);
const isArchitectural = (page: PlanDocumentPage) => page.kinds.includes('architectural') || page.flats.length > 0 || page.shortCodes > 0;
const roomsOn = (page: PlanDocumentPage) => page.flats.reduce((sum, flat) => sum + flat.rooms, 0);

/** A page's role from what is on it, before the floor plan sheet is chosen. */
function guess(page: PlanDocumentPage): PageRole {
  if (page.textSpans === 0) return 'unused';
  if (page.kinds.includes('electrical')) return 'electrical';
  if (page.kinds.includes('mechanical')) return 'mechanical';
  return isArchitectural(page) ? 'revision' : 'unused';
}

/**
 * Roles for every page: those already chosen are kept; a new document's pages
 * are guessed. If no page is the floor plan sheet yet, the page labelling the
 * most flats becomes it. A second electrical or mechanical sheet is left out.
 */
export function suggestRoles(documents: PickedDocument[], current: PageRoles): PageRoles {
  const roles: PageRoles = {};
  for (const doc of documents.filter(usable)) {
    roles[doc.id] = current[doc.id] ? {...current[doc.id]} : Object.fromEntries(doc.pages.map((page) => [page.index, guess(page)]));
  }
  const all = documents.filter(usable).flatMap((doc) => doc.pages.map((page) => ({doc, page})));
  if (!all.some(({doc, page}) => roles[doc.id][page.index] === 'floorPlan')) {
    // The page labelling the most flats; failing that, an architectural page
    // to prepare by hand, or a scan to trace.
    const best =
      all.filter(({page}) => page.flats.length > 0).sort((a, b) => b.page.flats.length - a.page.flats.length || roomsOn(b.page) - roomsOn(a.page))[0] ??
      all.find(({page}) => isArchitectural(page) && !page.kinds.includes('electrical') && !page.kinds.includes('mechanical')) ??
      all.find(({page}) => page.textSpans === 0);
    if (best) roles[best.doc.id][best.page.index] = 'floorPlan';
  }
  for (const layer of ['electrical', 'mechanical'] as const) {
    let seen = false;
    for (const {doc, page} of all) {
      if (roles[doc.id][page.index] !== layer) continue;
      if (seen) roles[doc.id][page.index] = 'unused';
      seen = true;
    }
  }
  return roles;
}

export function floorPlanPage(documents: PickedDocument[], roles: PageRoles): {doc: PickedDocument; page: PlanDocumentPage} | null {
  for (const doc of documents.filter(usable)) {
    const page = doc.pages.find((p) => roles[doc.id]?.[p.index] === 'floorPlan');
    if (page) return {doc, page};
  }
  return null;
}

/**
 * The page a document's electrical and mechanical sheets are drawn over: its
 * floor plan sheet or revised sheet if it has one, or else its first
 * architectural page, even one not otherwise taken.
 */
export function basePageOf(doc: PickedDocument, roles: PageRoles): number | null {
  if (!usable(doc)) return null;
  const taken = doc.pages.find((p) => roles[doc.id]?.[p.index] === 'floorPlan' || roles[doc.id]?.[p.index] === 'revision');
  if (taken) return taken.index;
  return doc.pages.find((p) => p.kinds.includes('architectural') && !p.kinds.includes('electrical') && !p.kinds.includes('mechanical'))?.index ?? null;
}

const where = (doc: PickedDocument, page: PlanDocumentPage) => (doc.pageCount && doc.pageCount > 1 ? `${doc.name}, page ${page.index}` : doc.name);

/** Whether `prepared` is the floor plan sheet's own preparation. */
export function preparedFor(prepared: PreparedPage | null, doc: PickedDocument, page: PlanDocumentPage): boolean {
  return Boolean(prepared && prepared.docId === doc.id && prepared.page === page.index);
}

/** What stands in the way of deriving, in words; empty when nothing does. */
export function problemsWith(documents: PickedDocument[], roles: PageRoles, flat: string | null, prepared: PreparedPage | null = null): string[] {
  const problems: string[] = [];
  const pages = documents.filter(usable).flatMap((doc) => doc.pages.map((page) => ({doc, page, role: roles[doc.id]?.[page.index] ?? 'unused'})));
  const floors = pages.filter((p) => p.role === 'floorPlan');
  if (floors.length === 0) problems.push('Choose the floor plan sheet: the page the flat\'s plan is derived from.');
  if (floors.length > 1) problems.push('Only one page can be the floor plan sheet.');
  const floor = floors[0];
  const ready = floor ? preparedFor(prepared, floor.doc, floor.page) : false;
  const need = floor ? needsPreparing(floor.page) : null;
  if (floor && need && !ready) {
    problems.push(
      need === 'scan'
        ? `${where(floor.doc, floor.page)} is a picture, with no lines or text to read: trace it first.`
        : floor.page.flats.length === 0
          ? `${where(floor.doc, floor.page)} has no flat labelled the way the tool finds one: prepare it first, to say which flat it is and what its lines are.`
          : `${where(floor.doc, floor.page)} is not drawn in the pens the tool reads walls by: prepare it first, to say what its lines are.`,
    );
  }
  if (floor && !flat && (!need || ready)) problems.push('Choose the flat.');
  if (ready && prepared!.kind === 'scan' && pages.some((p) => p.role !== 'unused' && p.role !== 'floorPlan')) {
    problems.push('A traced scan has no lines to place other sheets by: mark the revised, electrical and mechanical pages Not used.');
  }
  for (const p of pages) {
    if (p.role === 'unused') continue;
    if (p.page.textSpans === 0 && p.role !== 'floorPlan') problems.push(`${where(p.doc, p.page)} has no text to read: a scan can only be traced as the floor plan sheet.`);
    if (floor && !ready && p !== floor && p.page.scale && floor.page.scale && p.page.scale !== floor.page.scale) {
      problems.push(`${where(p.doc, p.page)} is at 1:${p.page.scale} and the floor plan sheet at 1:${floor.page.scale}: they need to be at one scale.`);
    }
  }
  for (const layer of ['electrical', 'mechanical'] as const) {
    if (pages.filter((p) => p.role === layer).length > 1) problems.push(`Only one ${layer} sheet can be taken.`);
  }
  for (const doc of documents.filter(usable)) {
    const trades = doc.pages.filter((page) => roles[doc.id]?.[page.index] === 'electrical' || roles[doc.id]?.[page.index] === 'mechanical');
    if (trades.length && basePageOf(doc, roles) === null) {
      problems.push(`${doc.name}: an electrical or mechanical sheet is read against the architectural page of its own set, and this document has none.`);
    }
  }
  return problems;
}

/** The request for the tool: the floor plan sheet, the revised sheets oldest first, the trade sheets by document. */
export function buildRequest(documents: PickedDocument[], roles: PageRoles, flat: string, prepared: PreparedPage | null = null): DeriveRequest {
  const floor = floorPlanPage(documents, roles);
  if (!floor) throw new Error('Choose the floor plan sheet.');
  const ready = preparedFor(prepared, floor.doc, floor.page);
  const order = new Map(documents.map((doc, i) => [doc.id, i]));
  const revisions = documents
    .filter(usable)
    .flatMap((doc) => doc.pages.filter((page) => roles[doc.id]?.[page.index] === 'revision').map((page) => ({doc, page})))
    .sort((a, b) => (a.page.date ?? '').localeCompare(b.page.date ?? '') || order.get(a.doc.id)! - order.get(b.doc.id)! || a.page.index - b.page.index)
    .map(({doc, page}) => ({document: doc.id, page: page.index}));
  const trades = documents.filter(usable).flatMap((doc) => {
    const pages: Record<string, TradeLayer> = {};
    for (const page of doc.pages) {
      const role = roles[doc.id]?.[page.index];
      if (role === 'electrical' || role === 'mechanical') pages[String(page.index)] = role;
    }
    const basePage = basePageOf(doc, roles);
    return Object.keys(pages).length && basePage !== null ? [{document: doc.id, basePage, pages}] : [];
  });
  return {flat, floorPlan: {document: floor.doc.id, page: floor.page.index, ...(ready ? {prepared: prepared!.prepId} : {})}, revisions, trades};
}
