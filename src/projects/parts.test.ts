/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {describe, expect, it} from 'vitest';
import {carriedParts, newParts, partsMedia, pickParts, registerProjectPart, reviveParts, sentParts} from './parts';

type Shelf = {boards: number; photo: string | null};

registerProjectPart<Shelf>({
  key: 'shelf',
  revive: (raw) => {
    const r = raw && typeof raw === 'object' ? (raw as Partial<Shelf>) : {};
    return {boards: typeof r.boards === 'number' ? r.boards : 0, photo: typeof r.photo === 'string' ? r.photo : null};
  },
  empty: () => ({boards: 0, photo: null}),
  media: (shelf) => (shelf.photo ? [shelf.photo] : []),
  toSave: (shelf) => (shelf ? {boards: shelf.boards} : undefined),
  sentOnCreate: false,
});

describe('project parts registry', () => {
  it('revives a registered part, with its stand-in for a project from before it', () => {
    expect(reviveParts({shelf: {boards: 3, photo: 'a.jpg'}})).toMatchObject({shelf: {boards: 3, photo: 'a.jpg'}});
    expect(reviveParts({})).toMatchObject({shelf: {boards: 0, photo: null}});
  });

  it('gives a new project the part given, or the empty one', () => {
    expect(newParts({shelf: {boards: 2, photo: null}})).toMatchObject({shelf: {boards: 2}});
    expect(newParts()).toMatchObject({shelf: {boards: 0}});
  });

  it('picks, sends and lists the media of the parts', () => {
    const doc = {shelf: {boards: 4, photo: 'b.jpg'}, other: 1} as never;
    expect(pickParts(doc)).toEqual({shelf: {boards: 4, photo: 'b.jpg'}});
    expect(sentParts(doc, 'save')).toEqual({shelf: {boards: 4}});
    expect(sentParts(doc, 'create')).toEqual({});
    expect(partsMedia(doc)).toEqual(['b.jpg']);
  });

  it('carries, on create, the parts that are not sent as named fields, as the source has them', () => {
    const shelf = {boards: 4, photo: 'b.jpg'};
    // Whole, not as a save would send it: the main process keeps what it is given as it is.
    expect(carriedParts({shelf} as never)).toEqual({shelf});
    expect(carriedParts({} as never)).toEqual({});
    expect(carriedParts(undefined)).toEqual({});
  });
});
