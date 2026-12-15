/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {APARTMENT_DATA} from '../../data/floorplanData';
import {RENDER_FRAME, RenderFrame} from '../../data/viewLayout';

/** Where Blender's camera stands and looks, in plan metres and degrees; orthographic when it has a width. */
export interface BlenderCamera {
  x: number;
  y: number;
  heading: number;
  /** Above the floor; eye height when not given. */
  eye?: number;
  /** Degrees down from level. */
  pitch?: number;
  /** An orthographic camera's width in metres, for the dollhouse; perspective when not given. */
  ortho?: number;
}

/**
 * The dollhouse's camera, as the axonometric looks at the flat: turned by its
 * azimuth, tilted down by its elevation (src/components/IsometricView.tsx
 * axesFor), orthographic, and wide enough for the whole plan with its walls
 * up to the cut in the picture's frame.
 */
export function dollhouseCamera(azimuth: number, elevation: number, cut: number, frame: RenderFrame = RENDER_FRAME): BlenderCamera {
  const {minX, maxX, minY, maxY} = APARTMENT_DATA.boundingBox;
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  // Towards the viewer, in plan x and y and height; their right; and up the picture.
  const back = {x: Math.sin(az) * Math.cos(el), y: Math.cos(az) * Math.cos(el), z: Math.sin(el)};
  const right = {x: Math.cos(az), y: -Math.sin(az), z: 0};
  const up = {x: back.y * right.z - back.z * right.y, y: back.z * right.x - back.x * right.z, z: back.x * right.y - back.y * right.x};
  const corners = [minX, maxX].flatMap((x) => [minY, maxY].flatMap((y) => [0, cut].map((z) => ({x, y, z}))));
  const extent = (axis: {x: number; y: number; z: number}) => {
    const along = corners.map((p) => p.x * axis.x + p.y * axis.y + p.z * axis.z);
    return Math.max(...along) - Math.min(...along);
  };
  const ortho = Math.max(extent(right), extent(up) * (frame.width / frame.height)) * 1.06;
  const centre = {x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: cut / 2};
  const away = 40;
  return {
    x: centre.x + back.x * away,
    y: centre.y + back.y * away,
    eye: centre.z + back.z * away,
    heading: ((-azimuth % 360) + 360) % 360,
    pitch: elevation,
    ortho,
  };
}
