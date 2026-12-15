/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * First-person viewport onto one room, standing where the render prompts put
 * the camera and facing the same eight headings.
 *
 * Exposes a capture handle so the current frame can be handed to an image
 * model as a structural reference — which is the whole reason the geometry is
 * built to true dimensions.
 */

import React, {forwardRef, useEffect, useImperativeHandle, useRef} from 'react';
import * as THREE from 'three';
import {ceilingFor} from '../data/ceilings';
import {CeilingHeights} from '../types/ceilings';
import {RoomData} from '../types/floorplan';
import {Item} from '../types/items';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';
import {StreetViewImage, SURROUNDINGS_FAR, withRenderSurroundings} from '../three/surroundings';
import {buildRoomScene, RoomSceneTextures} from '../three/buildRoomScene';
import {RENDER_FRAME, verticalFov} from '../data/viewLayout';

const EYE_HEIGHT = 1.6;
const FIELD_OF_VIEW = 75;

export interface RoomView3DHandle {
  /** The current frame as a PNG data URL, or null if not ready. */
  capture(): string | null;
}

interface RoomView3DProps {
  room: RoomData;
  items: Item[];
  balustrade: Balustrade;
  ceilings: CeilingHeights;
  surroundings: Surroundings;
  textures: RoomSceneTextures;
  cameraAt: {x: number; y: number};
  /** Compass heading in degrees; 0 looks north. */
  heading: number;
  /** The Street View panorama, once loaded, for surroundings that show it. */
  streetView?: StreetViewImage | null;
  className?: string;
  /** Not drawn while another picture covers it, so a Blender still renders with the processor to itself; capture still draws it. */
  paused?: boolean;
}

export const RoomView3D = forwardRef<RoomView3DHandle, RoomView3DProps>(
  ({room, items, balustrade, ceilings, surroundings, textures, cameraAt, heading, streetView = null, className, paused = false}, ref) => {
    const hostRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    /** Draws the frame the AI render is given: the scene without Street View. */
    const captureRef = useRef<(() => string) | null>(null);
    // Extra look applied on top of the heading by dragging.
    const lookRef = useRef({yaw: 0, pitch: 0});
    // Read by the render loop. Turning the camera must not rebuild the scene,
    // and the loop's closure would otherwise hold a stale heading.
    const headingRef = useRef(heading);
    headingRef.current = heading;
    const pausedRef = useRef(paused);
    pausedRef.current = paused;

    // Scene: rebuilt only when the room's contents change.
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return undefined;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        // Required for toDataURL to return the rendered frame.
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(0x0f172a);
      host.appendChild(renderer.domElement);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      rendererRef.current = renderer;

      const scene = new THREE.Scene();
      const built = buildRoomScene(room, items, textures, balustrade, ceilings, surroundings, streetView);
      scene.add(built.group);

      // Bright, even interior light: the walls are white and the point is
      // legibility, not mood.
      scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa3af, 2.2));
      scene.add(new THREE.AmbientLight(0xffffff, 0.5));
      const key = new THREE.DirectionalLight(0xffffff, 1.1);
      key.position.set(cameraAt.x + 2, ceilingFor(ceilings, room.id) + 1.5, cameraAt.y - 3);
      scene.add(key);

      const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.05, SURROUNDINGS_FAR);
      camera.position.set(cameraAt.x, EYE_HEIGHT, cameraAt.y);
      cameraRef.current = camera;

      const applyOrientation = () => {
        const yaw = ((headingRef.current + lookRef.current.yaw) * Math.PI) / 180;
        const pitch = (lookRef.current.pitch * Math.PI) / 180;
        // Heading 0 looks north, which is world -z.
        const direction = new THREE.Vector3(
          Math.sin(yaw) * Math.cos(pitch),
          Math.sin(pitch),
          -Math.cos(yaw) * Math.cos(pitch),
        );
        camera.lookAt(camera.position.clone().add(direction));
      };

      const resize = () => {
        const {clientWidth, clientHeight} = host;
        if (clientWidth === 0 || clientHeight === 0) return;
        renderer.setSize(clientWidth, clientHeight, false);
        camera.aspect = clientWidth / clientHeight;
        camera.updateProjectionMatrix();
      };

      // The render's picture: the frame and heading the prompt describes, level,
      // whatever look a drag has added. The view is put back after.
      captureRef.current = () =>
        withRenderSurroundings(built.group, () => {
          const yaw = (headingRef.current * Math.PI) / 180;
          const fov = camera.fov;
          renderer.setSize(RENDER_FRAME.width, RENDER_FRAME.height, false);
          camera.aspect = RENDER_FRAME.aspect;
          camera.fov = verticalFov(RENDER_FRAME);
          camera.updateProjectionMatrix();
          camera.lookAt(camera.position.clone().add(new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw))));
          renderer.render(scene, camera);
          const picture = renderer.domElement.toDataURL('image/png');
          camera.fov = fov;
          resize();
          applyOrientation();
          return picture;
        });

      let frame = 0;
      const tick = () => {
        if (!pausedRef.current) {
          applyOrientation();
          renderer.render(scene, camera);
        }
        frame = requestAnimationFrame(tick);
      };

      const observer = new ResizeObserver(resize);
      observer.observe(host);
      resize();
      tick();

      // Drag to look around from the same spot.
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      const onDown = (event: PointerEvent) => {
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        renderer.domElement.setPointerCapture(event.pointerId);
      };
      const onMove = (event: PointerEvent) => {
        if (!dragging) return;
        lookRef.current.yaw += (event.clientX - lastX) * 0.2;
        lookRef.current.pitch = Math.max(
          -60,
          Math.min(60, lookRef.current.pitch - (event.clientY - lastY) * 0.2),
        );
        lastX = event.clientX;
        lastY = event.clientY;
      };
      const onUp = (event: PointerEvent) => {
        dragging = false;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onDown);
      renderer.domElement.addEventListener('pointermove', onMove);
      renderer.domElement.addEventListener('pointerup', onUp);
      renderer.domElement.addEventListener('pointercancel', onUp);

      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onDown);
        renderer.domElement.removeEventListener('pointermove', onMove);
        renderer.domElement.removeEventListener('pointerup', onUp);
        renderer.domElement.removeEventListener('pointercancel', onUp);
        built.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
        rendererRef.current = null;
        cameraRef.current = null;
        captureRef.current = null;
      };
      // `heading` is read inside the loop rather than rebuilding the scene.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [room, items, balustrade, ceilings, surroundings, textures, cameraAt.x, cameraAt.y, streetView]);

    // Turning to a new heading resets the manual look, so the eight views stay
    // comparable with each other and with the prompts.
    useEffect(() => {
      lookRef.current = {yaw: 0, pitch: 0};
    }, [heading]);

    useImperativeHandle(ref, () => ({
      capture: () => {
        if (!captureRef.current) return null;
        try {
          return captureRef.current();
        } catch {
          return null;
        }
      },
    }));

    return <div ref={hostRef} className={className} style={{cursor: 'grab', touchAction: 'none'}} />;
  },
);

RoomView3D.displayName = 'RoomView3D';
