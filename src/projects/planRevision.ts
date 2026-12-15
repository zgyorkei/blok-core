/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The revised sheets' changes, as a person took them, applied to the plan
 * derived from the floor plan sheet: a room's fittings replaced by the
 * revision's, a stated area changed, each said in the room's description and
 * in the revision's stage, and the net living area added up again. The
 * plan's walls, doors, windows and dimensions are never touched: they stay
 * those measured off the floor plan sheet.
 */

import {CeilingHeights} from '../types/ceilings';
import {RevisionChange, RevisionResult} from '../types/planDocuments';

export const changeKey = (revision: number, change: RevisionChange) => `${revision}:${change.kind}:${change.roomId}`;
export const ceilingKey = (revision: number, roomId: string) => `${revision}:ceiling:${roomId}`;

/** What is taken unless a person says otherwise: what the tool suggests, and every ceiling note. */
export function suggestedChoices(revisions: RevisionResult[]): Record<string, boolean> {
  const taken: Record<string, boolean> = {};
  revisions.forEach((revision, i) => {
    for (const change of revision.changes) taken[changeKey(i, change)] = change.suggested;
    for (const note of revision.ceilings) taken[ceilingKey(i, note.roomId)] = true;
  });
  return taken;
}

/** "the revised sheet A-101 Revised plans (Architect, 2025-11-04)" */
export function describeSheet(revision: RevisionResult): string {
  const about = [revision.title, revision.date].filter(Boolean).join(', ');
  return `the revised sheet ${revision.sheet}${about ? ` (${about})` : ''}`;
}

interface RawRoom {
  id: string;
  code: string;
  description?: string;
  statedArea?: number | null;
  calculatedArea?: number;
  [field: string]: unknown;
}

interface RawPlan {
  rooms: RawRoom[];
  appliances: {roomId?: string; [field: string]: unknown}[];
  netLivingArea?: number;
  ceilingHeight?: number;
  source?: {stages?: {id: string; derived?: string; figures?: {label: string; value: string}[]}[]};
  [field: string]: unknown;
}

const metres2 = (value: number) => `${value.toFixed(2)} m²`;
const appended = (text: string | undefined, sentence: string) => `${text ? `${text.trim()} ` : ''}${sentence}`;

/** The plan with the changes taken, `taken` keyed by changeKey; the plan given is left as it is. */
export function applyRevisions(plan: unknown, revisions: RevisionResult[], taken: Record<string, boolean>): unknown {
  const next = structuredClone(plan) as RawPlan;
  if (!next || !Array.isArray(next.rooms)) return next;
  next.appliances = Array.isArray(next.appliances) ? next.appliances : [];

  revisions.forEach((revision, i) => {
    const sheet = describeSheet(revision);
    const took: string[] = [];
    const left: string[] = [];
    for (const change of revision.changes) {
      const what = change.kind === 'fittings' ? `the fittings of ${change.room}` : `the area of ${change.room}`;
      if (!taken[changeKey(i, change)]) {
        left.push(what);
        continue;
      }
      took.push(what);
      const room = next.rooms.find((r) => r.id === change.roomId);
      if (change.kind === 'fittings') {
        next.appliances = next.appliances
          .filter((a) => a.roomId !== change.roomId)
          .concat(change.after.map((fitting, n) => ({...fitting, id: `fx_r${i + 1}_${change.roomId}_${n}`})));
        if (room) room.description = appended(room.description, `Its fittings are as ${sheet} places them: ${change.moves.join('; ')}.`);
      } else if (room) {
        room.description = appended(room.description, `${sheet[0].toUpperCase()}${sheet.slice(1)} gives it ${metres2(change.after)} rather than ${metres2(change.before)}.`);
        room.statedArea = change.after;
      }
    }
    for (const note of revision.ceilings) {
      (taken[ceilingKey(i, note.roomId)] ? took : left).push(`the ceiling of ${note.room}, ${note.height.toFixed(2)} m`);
    }

    // The revision's stage says what was made of it.
    const stage = next.source?.stages?.find((s) => s.id === revision.stage.id);
    if (stage) {
      stage.figures = [
        ...(stage.figures ?? []),
        ...(took.length ? [{label: 'Taken into the plan', value: took.join('; ')}] : []),
        ...(left.length ? [{label: 'Left as the floor plan sheet has it', value: left.join('; ')}] : []),
      ];
      if (took.length || left.length) {
        stage.derived = appended(
          stage.derived,
          took.length
            ? `When the project was made, ${took.join(', ')} ${took.length > 1 ? 'were' : 'was'} taken from it${left.length ? `; ${left.join(', ')} left as the floor plan sheet has ${left.length > 1 ? 'them' : 'it'}` : ''}.`
            : `When the project was made, none of it was taken: the plan is the floor plan sheet's.`,
        );
      }
    }
  });

  const indoor = next.rooms.filter((r) => !/^E\d/i.test(r.code ?? ''));
  next.netLivingArea = Math.round(indoor.reduce((sum, r) => sum + (r.statedArea ?? r.calculatedArea ?? 0), 0) * 100) / 100;
  return next;
}

/** The ceiling heights the notes taken give, later revisions over earlier; none when none was taken. */
export function ceilingsFrom(plan: unknown, revisions: RevisionResult[], taken: Record<string, boolean>): CeilingHeights | undefined {
  const byRoom: Record<string, number> = {};
  revisions.forEach((revision, i) => {
    for (const note of revision.ceilings) {
      if (taken[ceilingKey(i, note.roomId)]) byRoom[note.roomId] = note.height;
    }
  });
  if (!Object.keys(byRoom).length) return undefined;
  const height = (plan as RawPlan | null)?.ceilingHeight;
  return {height: typeof height === 'number' && height >= 2 && height <= 6 ? height : 2.65, byRoom};
}
