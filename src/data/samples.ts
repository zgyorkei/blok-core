/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The sample projects the app offers to start from (scripts/make-samples.mjs
 * writes them into public/samples): typical places, made up, furnished with
 * real products. A sample is read when it is chosen, and made a project of
 * its own: its plan, its items with ids of their own, its surroundings.
 */

import {Item, ItemMode} from '../types/items';
import {FloorPlanModel} from '../types/floorplan';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';
import {CreateProjectInput} from '../projects/store';
import {DEFAULT_SURROUNDINGS} from './environments';
import {DEFAULT_BALUSTRADE} from './floorplanData';

export interface SampleEntry {
  id: string;
  title: string;
  kind: ItemMode;
  summary: string;
  area: number;
  outdoor: number;
  rooms: number;
  items: number;
  total: number;
  currency: string;
  outline: {boundingBox: {minX: number; minY: number; width: number; height: number}; rooms: {id: string; color: string; polygon: {x: number; y: number}[]}[]};
  footprints: {x: number; y: number; width: number; depth: number; rotation: number}[];
}

export interface Sample {
  id: string;
  title: string;
  kind: ItemMode;
  summary: string;
  plan: FloorPlanModel;
  items: Item[];
  surroundings?: Partial<Surroundings>;
  balustrade?: Balustrade;
}

/** The samples, as the project list shows them; none when they cannot be read (an empty list, not an error). */
export async function listSamples(): Promise<{collectedAt: string; samples: SampleEntry[]}> {
  try {
    const response = await fetch('samples/index.json');
    if (!response.ok) return {collectedAt: '', samples: []};
    return (await response.json()) as {collectedAt: string; samples: SampleEntry[]};
  } catch {
    return {collectedAt: '', samples: []};
  }
}

export async function loadSample(id: string): Promise<Sample> {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('That is not a sample.');
  const response = await fetch(`samples/${id}.json`);
  if (!response.ok) throw new Error(`The sample ${id} could not be read.`);
  return response.json() as Promise<Sample>;
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

/** A sample as a new project's input: its pieces with ids of their own, so two projects from one sample share none. */
export function projectFromSample(sample: Sample, name?: string): CreateProjectInput {
  const ids = new Map(sample.items.map((item) => [item.id, newId()]));
  const items = sample.items.map((item) => ({
    ...item,
    id: ids.get(item.id)!,
    groupId: ids.get(item.groupId) ?? ids.get(item.id)!,
    assemblyId: item.assemblyId ? `${item.assemblyId}-${ids.get(item.id)!.slice(0, 8)}` : null,
    attachment: item.attachment && ids.has(item.attachment.toId) ? {...item.attachment, toId: ids.get(item.attachment.toId)!} : null,
  }));
  return {
    name: name?.trim() || sample.title,
    floorplan: {source: 'generated', id: `sample-${sample.id}`, label: sample.title},
    plan: sample.plan,
    content: {
      items,
      itemMode: sample.kind,
      surroundings: {...DEFAULT_SURROUNDINGS, ...(sample.surroundings ?? {})},
      balustrade: sample.balustrade ?? DEFAULT_BALUSTRADE,
    },
  };
}
