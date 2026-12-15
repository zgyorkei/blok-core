/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Where things are in a render prompt, said by what they are near rather than measured.
import {describe, expect, it} from 'vitest';

import {chooseAnchors, distinctShortNames, Placed, placeAnchor, placeByAnchors, placeInRoom, roughLength, roundMeasures} from './promptLayout';

/** A thing on the far wall, 4 m across, from `from` to `to` metres off its left-hand wall. */
const onFarWall = (key: string, short: string, from: number, to: number, extra: Partial<Placed> = {}): Placed => ({
  key, short, surface: 'ahead', from, to, wallLength: 4, ahead: 3, across: (from + to) / 2 - 2, bottom: 0, top: 1, presence: (to - from) * 1, opening: false, ...extra,
});

describe('placing things in a prompt', () => {
  const bookcase = onFarWall('bookcase', 'bookcase', 0, 0.8, {top: 2, presence: 1.6});
  const door = onFarWall('door', 'terrace door', 1.4, 3.2, {top: 2.25, presence: 4, opening: true});
  const sideboard = onFarWall('sideboard', 'sideboard', 3.3, 4, {top: 0.85, presence: 0.6});
  const tv = onFarWall('tv', 'TV', 3.3, 3.9, {bottom: 1.2, top: 1.9, presence: 0.4});
  const lamp = onFarWall('lamp', 'floor lamp', 0.85, 1.3, {presence: 0.3});

  it('anchors on the doors and the largest pieces, largest first', () => {
    const anchors = chooseAnchors([bookcase, door, sideboard, tv, lamp]);
    expect(anchors.map((a) => a.key)).toEqual(['door', 'bookcase', 'sideboard']);
  });

  it('places an anchor in the room, by its wall and its corner', () => {
    expect(placeInRoom(bookcase)).toBe('against the far wall, flush into its left-hand corner');
    expect(placeInRoom(door)).toBe('in the middle of the far wall');
    expect(placeInRoom({...bookcase, surface: 'left', from: 2.6, to: 3, wallLength: 3})).toBe('at the far end of the wall on your left, in its corner with the far wall');
    expect(placeInRoom({...lamp, surface: null, ahead: 1, across: -0.5})).toBe('standing free in the room, close in front of you, a little to the left');
  });

  it('places the rest by the anchors: beside, between, above', () => {
    const anchors = [door, bookcase, sideboard];
    expect(placeByAnchors(lamp, anchors)).toBe('between the bookcase and the terrace door');
    expect(placeByAnchors(tv, anchors)).toBe('on the wall above the sideboard');
    expect(placeByAnchors(onFarWall('plant', 'plant', 3.25, 3.3), [door])).toBe('immediately to the right of the terrace door');
    expect(placeByAnchors({...lamp, surface: null, ahead: 2, across: -0.2, from: -0.4, to: 0}, [door])).toBe('in front of the terrace door');
  });

  it('tells two of a kind apart by where they are', () => {
    const pair = [onFarWall('a', 'bookcase', 0, 0.8), onFarWall('b', 'bookcase', 3, 3.8)];
    distinctShortNames(pair);
    expect(pair.map((t) => t.short)).toEqual(['left-hand bookcase', 'right-hand bookcase']);
  });

  it('rounds sizes, and says none finer than that', () => {
    expect(roughLength(0.84)).toBe('85 cm');
    expect(roughLength(4.26)).toBe('4.5 m');
    expect(roundMeasures('Enclosed by a 1.10 m frameless glass balustrade.')).toBe('Enclosed by a 110 cm frameless glass balustrade.');
    expect(roundMeasures('an edge 0.80 m tall, 1.54–1.95 m from its left end')).toBe('an edge about 80 cm tall, about 155 cm to 195 cm from its left end');
    expect(roundMeasures('a 20 mm lens and a 17.63 m² room')).toBe('a 20 mm lens and an 18 m² room');
    // Said once, and not again: a size already rounded is left as it is.
    expect(roundMeasures('about 4.5 m by 4.5 m')).toBe('about 4.5 m by 4.5 m');
  });

  it('places an anchor hung over another by it', () => {
    const tvHigh = {...tv, presence: 0.9};
    expect(placeAnchor(tvHigh, [sideboard])).toBe('on the wall above the sideboard');
    expect(placeAnchor(sideboard, [])).toBe('against the far wall, flush into its right-hand corner');
  });
});
