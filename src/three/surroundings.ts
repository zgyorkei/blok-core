/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The world outside the flat, for both 3D scenes.
 *
 * The panorama goes on a GroundedSkybox: a dome whose lower half is flattened
 * into a ground plane. Its ground is put at street level, the flat's height
 * below the eye, so looking down over the balustrade shows the street that
 * far below, and walking across the flat shifts the ground the way a real
 * view does. A plain skybox would sit at infinity and stop the view dead,
 * like a picture behind the glass.
 *
 * The panoramas were shot at street level, so this is an approximation:
 * buildings in them are painted onto the dome rather than modelled. From a
 * window it reads as a view, which is the point.
 */

import * as THREE from 'three';
import {GroundedSkybox} from 'three/examples/jsm/objects/GroundedSkybox.js';
import {APARTMENT_DATA, BALCONY_ROOM_ID} from '../data/floorplanData';
import {environmentById, environmentImage, streetRunAngle, surroundingsElevation} from '../data/environments';
import {Surroundings} from '../types/surroundings';

/** Matches the walkthrough and room views, so the dome is centred on the viewer's height. */
const EYE_HEIGHT = 1.6;
/**
 * Largest dome. Kept well inside the far plane, and not so large that the strip
 * of photo just below the horizon is stretched over hundreds of metres of
 * ground, which smears it at street level.
 */
const MAX_DOME_RADIUS = 150;
const MIN_DOME_RADIUS = 40;
/**
 * How far off the panorama's street-level horizon is taken to be: about
 * across a street or a courtyard. It sets how far below the eye that horizon
 * is put for a flat higher up.
 */
const HORIZON_DISTANCE = 50;

/**
 * Most the horizon is lowered, whatever the floor. High up, more of what is
 * seen is far off and stays near the horizon anyway; lowering it further
 * would push the whole panorama under the window.
 */
const MAX_HORIZON_DROP = 25;

/**
 * How many degrees the panorama's horizon drops below eye level, for a flat
 * this high: the angle down to the street at the horizon distance.
 */
function horizonDrop(elevation: number): number {
  return Math.min(MAX_HORIZON_DROP, (Math.atan(elevation / HORIZON_DISTANCE) * 180) / Math.PI);
}

/**
 * Remaps the dome's texture so the panorama's horizon sits `drop` degrees
 * below the eye.
 *
 * The photos were shot standing in the street, so what stood at the
 * photographer's eye level, a fence or a parked car, is on their horizon.
 * Seen from twenty metres up the same fence is well below the horizon and
 * the upper floors across the street are level with the eye. Lowering the
 * horizon gives exactly that: what is level with the eye comes from higher in
 * the photo, and the street is squeezed into the view downwards. Linear on
 * each side of the new horizon, with the zenith and nadir left where they are.
 */
function lowerHorizon(geometry: THREE.BufferGeometry, drop: number): void {
  if (drop <= 0.01) return;
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    // Latitude of this vertex as seen from the centre, -90 straight down.
    const seen = (uv.getY(i) - 0.5) * 180;
    const photo = seen < -drop ? -90 + ((seen + 90) * 90) / (90 - drop) : ((seen + drop) * 90) / (90 + drop);
    uv.setY(i, 0.5 + photo / 180);
  }
  uv.needsUpdate = true;
}

/**
 * Radius that puts the panorama's horizon where the dome's flat floor turns
 * up into its wall, so the buildings stand on the wall rather than lying on
 * the ground. GroundedSkybox flattens everything below 1.5 × height under
 * its centre; that has to be just below the lowered horizon.
 */
function domeRadius(height: number, drop: number): number {
  if (drop <= 0.01) return MAX_DOME_RADIUS;
  const radius = (1.5 * height) / Math.sin((drop * 1.1 * Math.PI) / 180);
  return Math.min(MAX_DOME_RADIUS, Math.max(MIN_DOME_RADIUS, radius));
}
/** Far plane the cameras need so the dome is never clipped. */
export const SURROUNDINGS_FAR = 400;
/** Below this the flat is at street level and has no building under it. */
const MIN_BUILDING_HEIGHT = 0.5;
/** How the domes are found again, to turn them without rebuilding the scene. */
const DOME_NAME = 'surroundings-dome';
const STREET_VIEW_DOME_NAME = 'surroundings-street-view';

/** Plan clockwise is a negative turn about world up. */
const turn = (heading: number) => (-heading * Math.PI) / 180;

/** The domes in a scene, the bundled environment's and Street View's. */
const domesIn = (group: THREE.Object3D) =>
  group.children.filter((child) => child.name === DOME_NAME || child.name === STREET_VIEW_DOME_NAME);

/**
 * Turns the environment in a scene already built, for a view that lets the
 * heading be dragged live. Does nothing until the image has loaded.
 */
export function turnSurroundings(group: THREE.Object3D, heading: number): void {
  for (const dome of domesIn(group)) dome.rotation.y = ((dome.userData.baseTurn as number | undefined) ?? 0) + turn(heading);
}

/**
 * Darkens the panoramas, all shot by day, by the sunlight's: 1 as shot, less
 * at dusk and at night. Like the turn, applied to a scene already built, and
 * to a dome that arrives later the next time it is called.
 */
export function lightSurroundings(group: THREE.Object3D, brightness: number): void {
  for (const dome of domesIn(group)) {
    const material = (dome as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    if (material?.color && material.color.r !== brightness) material.color.setScalar(brightness);
  }
}

/**
 * Runs `draw` with the scene as the AI renders must see it: Street View
 * hidden, and the bundled environment, if one is chosen, in its place.
 * Google's terms do not allow its imagery to be made into new images, so it
 * must never be in a reference frame.
 */
export function withRenderSurroundings<T>(group: THREE.Object3D, draw: () => T): T {
  const domes = domesIn(group);
  const visible = domes.map((dome) => dome.visible);
  for (const dome of domes) dome.visible = dome.name === DOME_NAME;
  try {
    return draw();
  } finally {
    domes.forEach((dome, i) => {
      dome.visible = visible[i];
    });
  }
}

/**
 * Turns a Street View dome so the street runs along the chosen side of the
 * plan. A dome's texture centre faces plan east (world +x) unturned; the
 * panorama's centre is the car's heading, a few degrees off the street's own
 * bearing at most. Turning by this puts the street at `runAngle`, the plan
 * angle the car drove at. The user's fine turn is added on top, per frame.
 */
const streetViewTurn = (image: StreetViewImage, runAngle: number) =>
  ((90 - runAngle - (image.heading - image.streetHeading)) * Math.PI) / 180;

/** A Street View panorama ready for a scene: the image, and where its centre and its street face. */
export interface StreetViewImage {
  canvas: HTMLCanvasElement;
  heading: number;
  streetHeading: number;
}

/**
 * Where the panorama was taken from, on the plan: the middle of the street,
 * out from the chosen side's facade.
 */
function streetViewCentre(surroundings: Surroundings, extent: ReturnType<typeof buildingExtent>) {
  const {minX, maxX, minY, maxY} = extent;
  const out = surroundings.streetDistance;
  switch (surroundings.streetSide) {
    case 'west':
      return {x: minX - out, y: (minY + maxY) / 2};
    case 'east':
      return {x: maxX + out, y: (minY + maxY) / 2};
    case 'north':
      return {x: (minX + maxX) / 2, y: minY - out};
    case 'south':
      return {x: (minX + maxX) / 2, y: maxY + out};
  }
}

type Track = <T extends THREE.BufferGeometry | THREE.Material>(thing: T) => T;

/** Plan extent of the flat's own walls, for the block of building beneath it. */
function buildingExtent() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const wall of APARTMENT_DATA.walls) {
    if (wall.type === 'balcony_parapet') continue;
    const half = wall.thickness / 2;
    minX = Math.min(minX, wall.start.x - half, wall.end.x - half);
    maxX = Math.max(maxX, wall.start.x + half, wall.end.x + half);
    minY = Math.min(minY, wall.start.y - half, wall.end.y - half);
    maxY = Math.max(maxY, wall.start.y + half, wall.end.y + half);
  }
  return {minX, maxX, minY, maxY};
}

/**
 * Adds the surroundings to `group`: the environment, once its image has
 * loaded, and the building the flat is part of, standing down to the street.
 *
 * With Street View on and its panorama given, that is what is shown; the
 * bundled environment is still added, hidden, for the AI renders to use (see
 * withRenderSurroundings). Nothing is added when neither is there.
 */
export function addSurroundings(
  group: THREE.Group,
  surroundings: Surroundings,
  track: Track,
  trackTexture: (texture: THREE.Texture) => void,
  streetView: StreetViewImage | null = null,
): void {
  const environment = environmentById(surroundings.environment);
  const street = surroundings.streetView ? streetView : null;
  if (!environment && !street) return;

  // The higher the floor, the further below the street, and the further the
  // view reaches over it.
  const elevation = Math.max(0, surroundingsElevation(surroundings));
  const extent = buildingExtent();
  const {minX, maxX, minY, maxY} = extent;
  const centre = {x: (minX + maxX) / 2, y: (minY + maxY) / 2};

  const addDome = (
    texture: THREE.Texture,
    name: string,
    baseTurn: number,
    visible: boolean,
    at: {x: number; y: number} = centre,
  ) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    // The ground is seen at a grazing angle; without this it smears. Three
    // clamps it to what the GPU supports.
    texture.anisotropy = 16;
    trackTexture(texture);
    // The camera that took the photo stood at street level; putting the
    // dome's ground that far below the eye, and its horizon below the eye
    // as well, is what lifts the view.
    const height = EYE_HEIGHT + elevation;
    const drop = horizonDrop(elevation);
    // A dome centred out in the street must still reach well past the far
    // side of the flat, or walking there would step out of it.
    const reach =
      Math.max(...[minX, maxX].flatMap((x) => [minY, maxY].map((y) => Math.hypot(x - at.x, y - at.y)))) + 15;
    const skybox = new GroundedSkybox(texture, height, Math.max(domeRadius(height, drop), reach));
    lowerHorizon(skybox.geometry, drop);
    track(skybox.geometry);
    track(skybox.material as THREE.Material);
    skybox.position.set(at.x, EYE_HEIGHT, at.y);
    skybox.userData.baseTurn = baseTurn;
    skybox.rotation.y = baseTurn + turn(surroundings.heading);
    skybox.name = name;
    skybox.visible = visible;
    skybox.renderOrder = -1;
    group.add(skybox);
  };

  if (street) {
    // The canvas is shared by every view; each scene gets its own texture of
    // it, disposed with the scene, while the canvas stays for the session.
    // Centred where it was taken, out in the street rather than on the flat,
    // so the street runs past the building instead of through it.
    addDome(
      new THREE.CanvasTexture(street.canvas),
      STREET_VIEW_DOME_NAME,
      streetViewTurn(street, streetRunAngle(surroundings.streetSide, surroundings.streetSwap)),
      true,
      streetViewCentre(surroundings, extent),
    );
  }

  if (environment) {
    new THREE.TextureLoader().load(
      environmentImage(environment),
      (texture) => addDome(texture, DOME_NAME, 0, !street),
      undefined,
      () => {
        /* a missing image leaves the view as it was */
      },
    );
  }

  if (elevation < MIN_BUILDING_HEIGHT) return;

  // The floors below, as one plain block, so the flat is not floating.
  const facade = track(new THREE.MeshStandardMaterial({color: 0xd6d3cc, roughness: 0.95}));
  const block = new THREE.Mesh(track(new THREE.BoxGeometry(maxX - minX, elevation, maxY - minY)), facade);
  block.position.set(centre.x, -elevation / 2 - 0.01, centre.y);
  block.receiveShadow = true;
  group.add(block);

  // The terrace is a slab sticking out of it rather than part of the block.
  const terrace = APARTMENT_DATA.rooms.find((room) => room.id === BALCONY_ROOM_ID);
  if (terrace) {
    const shape = new THREE.Shape(terrace.polygon.map((p) => new THREE.Vector2(p.x, -p.y)));
    const slab = track(new THREE.ExtrudeGeometry(shape, {depth: 0.25, bevelEnabled: false}));
    slab.rotateX(-Math.PI / 2);
    slab.translate(0, -0.26, 0);
    group.add(new THREE.Mesh(slab, facade));
  }
}
