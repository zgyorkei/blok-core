/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where things are in a render prompt, said as a person would brief a
 * photographer rather than as a surveyor would: the room's biggest things
 * first, each placed in the room ("flush into the far wall's left-hand
 * corner"), then the rest placed by them ("immediately to the left of the
 * terrace door", "on the wall above the sideboard"). Image models act on
 * that; a column of coordinates ("1.54–1.95 m from its left end") they read
 * and then ignore. No measure here is finer than a rounded size: the exact
 * geometry is the 3D render's to carry, which goes with the prompt.
 */

import {Surface} from './viewLayout';

/** A thing in the picture, where the camera sees it. */
export interface Placed {
  key: string;
  /** How it is referred to once it has been introduced: "the bookcase". */
  short: string;
  /** The wall it stands against, as seen; null when it stands free. */
  surface: Surface | null;
  /**
   * Along its wall, metres from the wall's first end: the far wall's left end
   * (its left-hand wall), a side wall's end nearest the camera.
   */
  from: number;
  to: number;
  /** That wall's length from its first end, where it is known. */
  wallLength: number | null;
  /** Its centre in the view: metres ahead of the camera, and across it, negative to the left. */
  ahead: number;
  across: number;
  /** Its bottom and top above the floor, metres. */
  bottom: number;
  top: number;
  /** How much of the picture it takes, for choosing the anchors: its face, metres squared. */
  presence: number;
  /** A door, window or archway. */
  opening: boolean;
}

/** Within this of a wall's end, a thing is in its corner. */
const CORNER = 0.2;
/** A piece's face, square metres, from which it can anchor the others: a sideboard's, not a coffee table's. */
const ANCHOR_FACE = 0.6;
/** An opening this wide or wider anchors: a door, a wide window. */
const ANCHOR_OPENING = 0.7;
const MAX_ANCHORS = 5;
/** Further than this from every anchor, a thing is placed in the room instead. */
const NEAR = 2.2;

/**
 * The things the rest are placed by: the doors and wide windows, then the
 * pieces with the largest faces, at most five; at least one, where anything is in view.
 */
export function chooseAnchors(things: Placed[]): Placed[] {
  const openings = things.filter((t) => t.opening && t.to - t.from >= ANCHOR_OPENING).sort((a, b) => b.presence - a.presence).slice(0, 2);
  // Two of a kind at most: a row of tables anchors by two of them, the rest by those.
  const kinds = new Map<string, number>();
  const pieces = things
    .filter((t) => !t.opening && t.presence >= ANCHOR_FACE)
    .sort((a, b) => b.presence - a.presence)
    .filter((t) => {
      const seen = kinds.get(t.short) ?? 0;
      kinds.set(t.short, seen + 1);
      return seen < 2;
    });
  const anchors = [...pieces.slice(0, MAX_ANCHORS - openings.length), ...openings];
  if (!anchors.length && things.length) anchors.push([...things].sort((a, b) => b.presence - a.presence)[0]);
  // The largest first, as the prompt introduces them.
  return anchors.sort((a, b) => b.presence - a.presence);
}

const sideWall = (surface: Surface) => `the wall on your ${surface}`;

/** Where a thing is in the room, in words: for an anchor, or for what is near no anchor. */
export function placeInRoom(t: Placed): string {
  const length = t.wallLength;
  const middle = (t.from + t.to) / 2;
  // A door or window is in its wall; a piece stands against it.
  const on = t.opening ? 'in' : 'against';
  const corner = t.opening ? 'right by' : 'flush into';
  if (t.surface === 'ahead') {
    if (length && t.to - t.from > length * 0.7) return `along most of the far wall`;
    if (t.from <= CORNER) return `${on} the far wall, ${corner} its left-hand corner`;
    if (length && t.to >= length - CORNER) return `${on} the far wall, ${corner} its right-hand corner`;
    if (!length) return `${on} the far wall`;
    const share = middle / length;
    return share < 0.4 ? `${on} the far wall, left of its centre` : share > 0.6 ? `${on} the far wall, right of its centre` : `in the middle of the far wall`;
  }
  if (t.surface === 'left' || t.surface === 'right') {
    const wall = sideWall(t.surface);
    if (length && t.to >= length - CORNER) return `at the far end of ${wall}, in its corner with the far wall`;
    if (!length) return `${on} ${wall}`;
    const share = middle / length;
    return share < 0.35 ? `${on} ${wall}, close to you` : share < 0.65 ? `halfway along ${wall}` : `towards the far end of ${wall}`;
  }
  const depth = t.ahead < 1.5 ? 'close in front of you' : t.ahead < 3 ? 'a few steps ahead of you' : 'well ahead of you, towards the far wall';
  const side = Math.abs(t.across) < 0.3 ? '' : `, ${Math.abs(t.across) < 0.9 ? 'a little ' : ''}to the ${t.across < 0 ? 'left' : 'right'}`;
  return `standing free in the room, ${depth}${side}`;
}

/** How much of a's run along the wall b's covers, as a share of a's. */
function overlap(a: Placed, b: Placed): number {
  const shared = Math.min(a.to, b.to) - Math.max(a.from, b.from);
  return shared / Math.max(0.01, a.to - a.from);
}

const distance = (a: Placed, b: Placed) => Math.hypot(a.ahead - b.ahead, a.across - b.across);

/** "immediately", "just", or nothing, for a gap between two things along a wall. */
const closeness = (gap: number) => (gap <= 0.1 ? 'immediately ' : gap <= 0.5 ? 'just ' : '');

/**
 * Where a thing is, said by the anchors near it: above or below one on the
 * same wall, beside one or between two, in a corner by one on the next wall,
 * in front of or beside one when it stands free. Placed in the room instead
 * when no anchor is near.
 */
/** On the wall above or below another on the same wall: a TV over a sideboard, a shelf over a desk; null when neither. */
function stacked(t: Placed, others: Placed[]): string | null {
  for (const a of others) {
    if (a.key === t.key || !t.surface || a.surface !== t.surface) continue;
    if (overlap(t, a) < 0.5 && overlap(a, t) < 0.5) continue;
    if (t.bottom >= a.top - 0.05) return `on the wall above the ${a.short}`;
    if (t.top <= a.bottom + 0.05) return `below the ${a.short}`;
  }
  return null;
}

/** Where an anchor is: above or below one introduced before it, else in the room. */
export function placeAnchor(t: Placed, before: Placed[]): string {
  return stacked(t, before) ?? placeInRoom(t);
}

export function placeByAnchors(t: Placed, anchors: Placed[]): string {
  const others = anchors.filter((a) => a.key !== t.key);
  const sameWall = t.surface ? others.filter((a) => a.surface === t.surface) : [];

  const onOrUnder = stacked(t, others);
  if (onOrUnder) return onOrUnder;

  if (t.surface) {
    // Beside one on the same wall, or between two.
    const before = sameWall.filter((a) => a.to <= t.from + 0.05).sort((a, b) => b.to - a.to)[0];
    const after = sameWall.filter((a) => a.from >= t.to - 0.05).sort((a, b) => a.from - b.from)[0];
    const gapBefore = before ? Math.max(0, t.from - before.to) : Infinity;
    const gapAfter = after ? Math.max(0, after.from - t.to) : Infinity;
    if (before && after && gapBefore <= 1.2 && gapAfter <= 1.2) return `between the ${before.short} and the ${after.short}`;
    const ahead = t.surface === 'ahead';
    if (Math.min(gapBefore, gapAfter) <= 1.5) {
      if (gapBefore <= gapAfter) {
        // After the anchor: to its right on the far wall, beyond it on a side wall.
        return ahead ? `${closeness(gapBefore)}to the right of the ${before.short}` : `${closeness(gapBefore)}beyond the ${before.short}, further along ${sideWall(t.surface)}`;
      }
      return ahead ? `${closeness(gapAfter)}to the left of the ${after.short}` : `${closeness(gapAfter)}this side of the ${after.short}, nearer to you along ${sideWall(t.surface)}`;
    }
    // In a corner, by one on the next wall.
    const cornerSide: Surface | null =
      ahead ? (t.from <= CORNER ? 'left' : t.wallLength && t.to >= t.wallLength - CORNER ? 'right' : null) : t.wallLength && t.to >= t.wallLength - CORNER ? 'ahead' : null;
    if (cornerSide) {
      const neighbour = others.find((a) =>
        cornerSide === 'ahead'
          ? a.surface === 'ahead' && (t.surface === 'left' ? a.from <= CORNER : Boolean(a.wallLength && a.to >= a.wallLength - CORNER))
          : a.surface === cornerSide && Boolean(a.wallLength && a.to >= a.wallLength - CORNER),
      );
      if (neighbour) return `in the corner, beside the ${neighbour.short}`;
    }
  }

  // Standing free, or against a wall no anchor is on: by the nearest anchor.
  const nearest = [...others].sort((a, b) => distance(t, a) - distance(t, b))[0];
  if (!nearest || distance(t, nearest) > NEAR) return placeInRoom(t);
  if (!t.surface) {
    const level = Math.abs(t.across - nearest.across) < 0.8;
    if (level && t.ahead < nearest.ahead) return `in front of the ${nearest.short}`;
    if (level) return `beyond the ${nearest.short}`;
    return `beside the ${nearest.short}, on its ${t.across < nearest.across ? 'left' : 'right'} as you look at it`;
  }
  return `${placeInRoom(t)}, near the ${nearest.short}`;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

/**
 * The short names made unique among the things given, by where each is
 * across the picture: "left-hand bookcase", "middle window", "second table
 * from the left". Given the anchors, the only things referred to by name.
 */
export function distinctShortNames(things: Placed[]): void {
  const byName = new Map<string, Placed[]>();
  for (const t of things) byName.set(t.short, [...(byName.get(t.short) ?? []), t]);
  for (const [name, same] of byName) {
    if (same.length < 2) continue;
    [...same]
      .sort((a, b) => a.across - b.across)
      .forEach((t, rank) => {
        const last = rank === same.length - 1;
        t.short =
          same.length === 2
            ? `${rank === 0 ? 'left-hand' : 'right-hand'} ${name}`
            : same.length === 3
              ? rank === 1 ? `middle ${name}` : `${name} on the ${rank === 0 ? 'left' : 'right'}`
              : last ? `rightmost ${name}` : `${ORDINALS[rank]} ${name} from the left`;
      });
  }
}

/** A length rounded for a prompt: whole centimetres to the nearest five below 3 m, half metres above. */
export function roughLength(metres: number): string {
  if (metres >= 3) return `${Math.round(metres * 2) / 2} m`;
  return `${Math.max(5, Math.round((metres * 100) / 5) * 5)} cm`;
}

/**
 * Any measure finer than that, from the phrases other modules write (a
 * balustrade's "1.10 m", a fitting's size), rounded the same way and said as
 * "about": "about 110 cm". Areas and lenses are left alone.
 */
export function roundMeasures(text: string): string {
  // After "a", the size is an adjective: "a 110 cm glass balustrade", the article as the number is said ("an 80 cm").
  const sized = (article: string | undefined, rough: string) =>
    article ? `${/^(8|11 |18 )/.test(rough) ? (article[0] === 'A' ? 'An' : 'an') : article[0] === 'A' ? 'A' : 'a'} ${rough}` : `about ${rough}`;
  return text
    .replace(/\b(?:(an?|An?) )?(?:about |around |some )?(\d+\.\d+)\s*[–-]\s*(\d+\.\d+)\s*m(?![²m\w])/g, (_: string, article: string | undefined, a: string, b: string) => sized(article, `${roughLength(Number(a))} to ${roughLength(Number(b))}`))
    // A size already rounded, "4.5 m", is left as it is written.
    .replace(/\b(?:(an?|An?) )?(?:about |around |some )?(\d+\.\d+)\s*m(?![²m\w])/g, (match: string, article: string | undefined, value: string) =>
      roughLength(Number(value)) === `${value} m` ? match : sized(article, roughLength(Number(value))))
    .replace(/\b(?:(an?|An?) )?(\d+\.\d+)\s*m²/g, (_: string, article: string | undefined, value: string) => sized(article, `${Math.round(Number(value))} m²`));
}
