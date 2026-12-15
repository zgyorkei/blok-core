/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A project at a glance: the plan's rooms with the items standing in
 * them. Drawn in plan metres, so it needs nothing but the data.
 */

import React from 'react';
import {ProjectSummary} from '../../types/project';

const PADDING = 0.3;

export const PlanThumbnail: React.FC<{
  outline: ProjectSummary['outline'];
  footprints: ProjectSummary['footprints'];
}> = ({outline, footprints}) => {
  if (!outline) {
    return <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-600">No preview</div>;
  }

  const {minX, minY, width, height} = outline.boundingBox;

  return (
    <svg
      viewBox={`${minX - PADDING} ${minY - PADDING} ${width + PADDING * 2} ${height + PADDING * 2}`}
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full"
      aria-hidden="true"
    >
      {outline.rooms.map((room) => (
        <polygon
          key={room.id}
          points={room.polygon.map((point) => `${point.x},${point.y}`).join(' ')}
          fill={room.color}
          fillOpacity={0.3}
          stroke="#94a3b8"
          strokeWidth={0.05}
          strokeLinejoin="round"
        />
      ))}
      {footprints.map((piece, index) => (
        <rect
          key={index}
          x={piece.x - piece.width / 2}
          y={piece.y - piece.depth / 2}
          width={piece.width}
          height={piece.depth}
          // Clockwise degrees about the piece's centre, as on the plan.
          transform={`rotate(${piece.rotation} ${piece.x} ${piece.y})`}
          fill="#fbbf24"
          fillOpacity={0.7}
          stroke="#f59e0b"
          strokeWidth={0.02}
        />
      ))}
    </svg>
  );
};
