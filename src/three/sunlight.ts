/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The walkthrough's light, from the project's sunlight (src/data/sunlight.ts):
 * the sun, where it stands over the plan, casting shadows, so it lays patches
 * of sun through the windows it shines in at; and the light of the sky, all round.
 * How bright each is shown comes from the app's light model's exposure (BLOK.AI's src/data/lightSources.ts):
 * the daylight against the reference afternoon, the eye opening up in the dark, so a night
 * or a dull day shows only the lamps' light (BLOK.AI's src/three/lamps.ts), and no light of its own.
 * Set once on a scene already built, and again whenever the sunlight or the lamps change,
 * without rebuilding it.
 */

import * as THREE from 'three';
import {APARTMENT_DATA} from '../data/floorplanData';
import {daylight, directSun, sunOnPlan} from '../data/sunlight';
import {Sunlight} from '../types/surroundings';

/**
 * How bright the daylight and the direct sun are shown, the reference 1: an app's exposure, as a camera would set it
 * (BLOK.AI's src/data/lightSources.ts Exposure).
 */
export interface DaylightShown {
  daylight: number;
  sun: number;
}

export interface SceneLights {
  sun: THREE.DirectionalLight;
  sky: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  /** How bright the panoramas are shown, 1 as shot (src/three/surroundings.ts lightSurroundings). */
  surroundings: number;
  /** The windows' glass, its glow and tint dimmed with the daylight. */
  glass: THREE.MeshStandardMaterial[];
}

/** The name the windows' glass material goes by (src/three/buildApartmentScene.ts). */
export const WINDOW_GLASS = 'window-glass';
const GLASS_DAY = new THREE.Color(0xcfe8ff);
const GLASS_NIGHT = new THREE.Color(0x1c2433);
const GLASS_GLOW = 0.4;

/** The windows' glass materials in a scene built. */
function glassIn(group: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const found = new Set<THREE.MeshStandardMaterial>();
  group.traverse((node) => {
    const material = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (material && !Array.isArray(material) && material.name === WINDOW_GLASS) found.add(material);
  });
  return [...found];
}

const SHADOW_MAP = 2048;
/** How far beyond the plan the sun's shadows are worked out: the balustrade's shadow on a low sun, the facade's. */
const SHADOW_MARGIN = 3;

const WARM_SUN = new THREE.Color(1.0, 0.66, 0.4);
const DAY_SUN = new THREE.Color(1.0, 0.96, 0.9);
const DAY_SKY = new THREE.Color(0xdbe7f5);
const GREY_SKY = new THREE.Color(0xe3e6ea);
const NIGHT_SKY = new THREE.Color(0x2b3550);
const GROUND = new THREE.Color(0x9aa3af);
const WHITE = new THREE.Color(0xffffff);

/** The plan's box, its middle and how far its corners reach from it. */
function planExtent() {
  const {minX, maxX, minY, maxY} = APARTMENT_DATA.boundingBox;
  return {centre: {x: (minX + maxX) / 2, y: (minY + maxY) / 2}, radius: Math.hypot(maxX - minX, maxY - minY) / 2 + SHADOW_MARGIN};
}

/**
 * Adds the lights to a scene, the renderer set to draw the sun's shadows, and finds the windows' glass in the flat
 * built into it, `group`. Placed by `applySunlight`.
 */
export function addSceneLights(scene: THREE.Scene, renderer: THREE.WebGLRenderer, group: THREE.Object3D): SceneLights {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const sky = new THREE.HemisphereLight(DAY_SKY, GROUND, 1.6);
  const ambient = new THREE.AmbientLight(WHITE, 0.5);
  const sun = new THREE.DirectionalLight(DAY_SUN, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sky, ambient, sun, sun.target);
  return {sun, sky, ambient, surroundings: 1, glass: glassIn(group)};
}

/** The sky's light, the reference 1: the floor of the sky light shown, so the rooms are never pitch black. */
const DARKEST_SKY = 0.012;

/**
 * Puts the lights where and as the sunlight has them; `north` is the compass bearing the top of the plan faces,
 * `shown` how bright the daylight and the sun are shown (the app's light model's exposure), the reference 1.
 */
export function applySunlight(lights: SceneLights, sunlight: Sunlight, north: number, shown: DaylightShown): void {
  const {centre, radius} = planExtent();
  const day = daylight(sunlight.elevation);
  const direct = directSun(sunlight);

  // The sun, beyond the plan the way it shines from, its shadows covering the whole plan.
  const toward = sunOnPlan(sunlight, north);
  const up = Math.max(0.02, sunlight.elevation) * (Math.PI / 180);
  const away = radius + 20;
  const {sun} = lights;
  sun.position.set(centre.x + toward.x * Math.cos(up) * away, Math.sin(up) * away, centre.y + toward.y * Math.cos(up) * away);
  sun.target.position.set(centre.x, 0, centre.y);
  sun.target.updateMatrixWorld();
  const shadow = sun.shadow.camera;
  shadow.left = -radius;
  shadow.right = radius;
  shadow.top = radius;
  shadow.bottom = -radius;
  shadow.near = 1;
  shadow.far = away + radius + 10;
  shadow.updateProjectionMatrix();
  // Low, the sun is warm; higher, near white.
  sun.color.copy(WARM_SUN).lerp(DAY_SUN, Math.min(1, Math.max(0, sunlight.elevation) / 25));
  // As bright as the reference afternoon's 2.4, by the sun's light outdoors and the eye's exposure.
  sun.intensity = 2.4 * shown.sun;
  sun.castShadow = direct > 0 && shown.sun > 0.001;
  // Through haze the shadows' edges blur.
  sun.shadow.radius = sunlight.sky === 'hazy' ? 6 : 2;

  // The sky all round, 2.0 at the reference afternoon (as the walkthrough always was by day), by the
  // daylight in the rooms and the eye's exposure; grey under cloud, dark blue at night.
  const level = Math.max(DARKEST_SKY, shown.daylight);
  lights.sky.color.copy(NIGHT_SKY).lerp(sunlight.sky === 'overcast' ? GREY_SKY : DAY_SKY, day);
  lights.sky.groundColor.copy(GROUND).multiplyScalar(0.3 + 0.7 * day);
  lights.sky.intensity = 2.0 * level;
  // What fills the shadows: the daylight's bounce. The lamps' own bounce is theirs (src/three/lamps.ts).
  lights.ambient.color.copy(WHITE);
  lights.ambient.intensity = 0.6 * level;
  lights.surroundings = 0.2 + 0.8 * day * (sunlight.sky === 'overcast' ? 0.85 : 1);
  // A window by day is bright with the sky; after dark it is dark glass, the room's light on it all it shows.
  for (const glass of lights.glass) {
    glass.color.copy(GLASS_NIGHT).lerp(GLASS_DAY, day);
    glass.emissiveIntensity = GLASS_GLOW * day;
  }
}
