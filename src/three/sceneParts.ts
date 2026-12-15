/**
 * A scene part: something an app draws into a built scene that the library itself does not know,
 * as a fitted kitchen or the doors in their openings.
 *
 * The scene builders (buildApartmentScene, buildModelScene, buildRoomScene) take a list of parts.
 * Each part is asked for its object once per scene; it may say which wall openings it fills (the walls
 * then leave them open) and which of the plan's fixtures it stands for (their plain footprints are
 * then left out).
 */

import * as THREE from 'three';

/** Which builder asks. */
export type SceneKind = 'apartment' | 'model' | 'room';

export interface ScenePartContext {
  /** Keeps a geometry, material or texture for the scene's dispose(). */
  track: <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(thing: T) => T;
  /** A media file name as a URL, for textures and models. */
  mediaUrl?: (file: string) => string;
  /** Called when a texture arrives, so the view can draw again. */
  onChange?: () => void;
  /** A cutaway's plane: what is on its far side is not drawn. */
  clip?: THREE.Plane;
  /** The builder that asks. */
  scene: SceneKind;
  /** For a room scene: the room drawn. */
  room?: string;
}

/** What a part belongs with: a view that hides the walls hides 'walls' parts, one that hides the fixtures 'fixtures' parts. */
export type ScenePartLayer = 'walls' | 'fixtures';

export interface ScenePart {
  /** What it belongs with; 'fixtures' when not given. */
  layer?: ScenePartLayer;
  /** The part's object, or null when it has nothing to show in this scene. */
  build(context: ScenePartContext): THREE.Object3D | null;
  /** The wall openings it fills (door ids), which the walls leave open. */
  openings?: string[];
  /** The plan's fixtures it stands for (fixture ids), which are then not drawn as plain boxes. */
  covers?: string[];
}

/** Every opening the parts fill. */
export function partOpenings(parts: readonly ScenePart[] | null | undefined): Set<string> {
  return new Set((parts ?? []).flatMap((part) => part.openings ?? []));
}

/** The fixtures not covered by any part. */
export function uncoveredFixtures<T extends {id: string}>(
  fixtures: T[],
  parts: readonly ScenePart[] | null | undefined,
): T[] {
  const covered = new Set((parts ?? []).flatMap((part) => part.covers ?? []));
  return covered.size ? fixtures.filter((fixture) => !covered.has(fixture.id)) : fixtures;
}

/**
 * Adds each part's object to the group; only the given layer's parts when a layer is given.
 * Returns the parts that drew something, whose covers then stand for their fixtures.
 */
export function addSceneParts(
  group: THREE.Object3D,
  parts: readonly ScenePart[] | null | undefined,
  context: ScenePartContext,
  layer?: ScenePartLayer,
): ScenePart[] {
  const drawn: ScenePart[] = [];
  for (const part of parts ?? []) {
    if (layer && (part.layer ?? 'fixtures') !== layer) continue;
    const object = part.build(context);
    if (!object) continue;
    group.add(object);
    drawn.push(part);
  }
  return drawn;
}
