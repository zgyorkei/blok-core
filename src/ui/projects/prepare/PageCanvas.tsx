/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A page's picture to work on: zoomed with the wheel about the pointer,
 * panned by dragging with the middle button, with Space held, or with the
 * hand tool, and an overlay drawn in the picture's own pixels. Every other
 * press reaches the caller in those pixels.
 */

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Maximize, Minus, Plus} from 'lucide-react';
import {Pt} from '../../../types/planDocuments';
import {crossOriginFor} from '../../crossOriginFor';

interface Props {
  imageUrl: string;
  width: number;
  height: number;
  /** Drag to pan, whatever the button. */
  panning?: boolean;
  cursor?: string;
  onDown?: (p: Pt, event: React.PointerEvent) => void;
  onMove?: (p: Pt, event: React.PointerEvent) => void;
  onUp?: (p: Pt, event: React.PointerEvent) => void;
  /** Laid between the picture and the overlay, the size of the picture: a mask to paint on, say. */
  under?: React.ReactNode;
  /** The overlay, in the picture's pixels; given the zoom, to keep marks a steady size on screen. */
  children?: (zoom: number) => React.ReactNode;
}

export const PageCanvas: React.FC<Props> = ({imageUrl, width, height, panning, cursor, onDown, onMove, onUp, under, children}) => {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({zoom: 0.2, x: 0, y: 0});
  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{x: number; y: number; vx: number; vy: number} | null>(null);
  const [space, setSpace] = useState(false);

  const fit = useCallback(() => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !width || !height) return;
    const zoom = Math.min(rect.width / width, rect.height / height) * 0.96;
    setView({zoom, x: (rect.width - width * zoom) / 2, y: (rect.height - height * zoom) / 2});
  }, [width, height]);
  useEffect(() => fit(), [fit, imageUrl]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !/^(INPUT|TEXTAREA|SELECT)$/.test((event.target as HTMLElement)?.tagName ?? '')) {
        setSpace(true);
        event.preventDefault();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpace(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // The wheel zooms about the pointer. Not passive, so the page does not scroll.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const {zoom, x, y} = viewRef.current;
      const next = Math.max(0.03, Math.min(8, zoom * Math.exp(-event.deltaY * 0.0015)));
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      setView({zoom: next, x: px - ((px - x) * next) / zoom, y: py - ((py - y) * next) / zoom});
    };
    el.addEventListener('wheel', wheel, {passive: false});
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const toPicture = (event: React.PointerEvent): Pt => {
    const rect = box.current!.getBoundingClientRect();
    const {zoom, x, y} = viewRef.current;
    return [(event.clientX - rect.left - x) / zoom, (event.clientY - rect.top - y) / zoom];
  };

  const zoomBy = (factor: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const {zoom, x, y} = viewRef.current;
    const next = Math.max(0.03, Math.min(8, zoom * factor));
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setView({zoom: next, x: cx - ((cx - x) * next) / zoom, y: cy - ((cy - y) * next) / zoom});
  };

  return (
    <div
      ref={box}
      className="relative w-full h-full overflow-hidden bg-slate-200 select-none"
      style={{cursor: drag.current ? 'grabbing' : panning || space ? 'grab' : cursor ?? 'crosshair', touchAction: 'none'}}
      onPointerDown={(event) => {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        if (event.button === 1 || panning || space) {
          drag.current = {x: event.clientX, y: event.clientY, vx: viewRef.current.x, vy: viewRef.current.y};
          event.preventDefault();
          return;
        }
        if (event.button === 0) onDown?.(toPicture(event), event);
      }}
      onPointerMove={(event) => {
        if (drag.current) {
          const d = drag.current;
          setView((v) => ({...v, x: d.vx + event.clientX - d.x, y: d.vy + event.clientY - d.y}));
          return;
        }
        onMove?.(toPicture(event), event);
      }}
      onPointerUp={(event) => {
        if (drag.current) {
          drag.current = null;
          return;
        }
        onUp?.(toPicture(event), event);
      }}
      data-testid="page-canvas"
    >
      <div
        style={{position: 'absolute', left: 0, top: 0, width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: '0 0'}}
        data-zoom={view.zoom}
      >
        <img src={imageUrl} crossOrigin={crossOriginFor(imageUrl)} alt="" draggable={false} style={{position: 'absolute', left: 0, top: 0, width, height, maxWidth: 'none'}} />
        {under}
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none'}} data-testid="page-overlay">
          {children?.(view.zoom)}
        </svg>
      </div>
      <div className="absolute right-2 bottom-2 flex gap-1" onPointerDown={(event) => event.stopPropagation()}>
        {[
          [Minus, () => zoomBy(1 / 1.4), 'Zoom out'],
          [Plus, () => zoomBy(1.4), 'Zoom in'],
          [Maximize, fit, 'Fit the page'],
        ].map(([Icon, act, label]) => {
          const I = Icon as typeof Plus;
          return (
            <button key={label as string} onClick={act as () => void} title={label as string} className="p-1.5 rounded bg-slate-900/80 text-slate-100 hover:bg-slate-800">
              <I className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>
    </div>
  );
};
