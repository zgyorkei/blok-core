/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Writes src/data/plans/sample.json, the plan the app ships for a new project
 * to start on: a made-up two-bedroom flat, laid out here rather than derived
 * from anyone's drawing, so the app gives away nobody's home.
 *
 * It is shaped as a derived plan is: walls stop at the jambs and each opening
 * sits in the gap, room outlines are the floor inside the walls, areas and
 * perimeters are measured from them, and every dimension string is the
 * length it is drawn at. Change it here and run this again; projects already
 * made keep the copy they have.
 *
 *   node scripts/make-sample-plan.mjs
 *
 * Plan metres, x to the right and y down the page, the top of the page north.
 * The flat's floor is 0 to 10 across and 0 to 7 down, inside 30 cm outer walls;
 * the entrance is off the stair corridor along the north wall, the balcony
 * along the south.
 */

import {writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'plans', 'sample.json');
const r3 = (value) => Math.round(value * 1000) / 1000;
const r2 = (value) => Math.round(value * 100) / 100;
const p = (x, y) => ({x: r3(x), y: r3(y)});

// ---- walls -------------------------------------------------------------------------

const walls = [];

/**
 * A wall along one axis, from `from` to `to`, at `at` across it, broken at
 * each gap: an opening's jambs, as a drawing leaves them.
 */
function wallRun(id, axis, at, from, to, thickness, type, material, gaps = []) {
  const cuts = [[from, from], ...gaps.sort((a, b) => a[0] - b[0]), [to, to]];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i][1];
    const b = cuts[i + 1][0];
    if (b - a < 0.01) continue;
    walls.push({
      id: `${id}${String.fromCharCode(97 + i)}`,
      start: axis === 'x' ? p(a, at) : p(at, a),
      end: axis === 'x' ? p(b, at) : p(at, b),
      thickness,
      type,
      isLoadBearing: type !== 'interior_partition' || material === 'concrete',
      ...(material ? {material} : {}),
    });
  }
}

// Outer walls, run past each corner by half a wall so the corners close.
wallRun('north', 'x', -0.15, -0.3, 10.3, 0.3, 'party_wall', 'masonry', [[4.0, 5.0]]);
wallRun('west', 'y', -0.15, -0.3, 7.3, 0.3, 'exterior', 'masonry', [[1.0, 2.4], [4.6, 5.8]]);
wallRun('east', 'y', 10.15, -0.3, 7.3, 0.3, 'exterior', 'masonry', [[0.8, 2.0], [4.0, 5.6]]);
wallRun('south', 'x', 7.15, -0.3, 10.3, 0.3, 'exterior', 'masonry', [[1.2, 2.2], [7.0, 8.6]]);
// The spine: a concrete wall between the hall and bathroom and the open kitchen and living room.
wallRun('spine', 'y', 5.6, 0, 7.0, 0.2, 'interior_partition', 'concrete', [[3.2, 4.1]]);
// Partitions.
wallRun('hall', 'y', 3.45, 0, 7.0, 0.1, 'interior_partition', 'partition', [[2.3, 3.2], [3.5, 4.3]]);
wallRun('beds', 'x', 3.35, 0, 3.45, 0.1, 'interior_partition', 'partition');
wallRun('bath', 'x', 4.45, 3.45, 5.6, 0.1, 'interior_partition', 'partition', [[3.9, 4.7]]);
// The balcony's edge: its three open sides.
wallRun('parapet_s', 'x', 8.875, 0.15, 9.85, 0.15, 'balcony_parapet');
wallRun('parapet_w', 'y', 0.225, 7.3, 8.95, 0.15, 'balcony_parapet');
wallRun('parapet_e', 'y', 9.775, 7.3, 8.95, 0.15, 'balcony_parapet');

// ---- openings ---------------------------------------------------------------------

const openings = [];

function door(id, roomId, [x1, y1], [x2, y2], width, hinge, leafTip, label) {
  openings.push({
    id, type: 'door', start: p(x1, y1), end: p(x2, y2), width, height: 2.1,
    hinge: p(...hinge), leafTip: p(...leafTip), label, roomId,
  });
}

function window_(id, roomId, [x1, y1], [x2, y2], width, height, sillHeight, label) {
  openings.push({id, type: 'window', start: p(x1, y1), end: p(x2, y2), width, height, sillHeight, label, roomId});
}

door('entrance', '01_hall', [4.0, -0.15], [5.0, -0.15], 1.0, [4.0, -0.15], [4.0, 0.85], 'Entrance door 100×210 cm');
door('door_bedroom', '02_bedroom', [3.45, 2.3], [3.45, 3.2], 0.9, [3.45, 2.3], [2.55, 2.3], 'Door 90×210 cm');
door('door_main_bedroom', '03_main_bedroom', [3.45, 3.5], [3.45, 4.3], 0.8, [3.45, 4.3], [2.65, 4.3], 'Door 80×210 cm');
door('door_bathroom', '04_bathroom', [3.9, 4.45], [4.7, 4.45], 0.8, [3.9, 4.45], [3.9, 5.25], 'Door 80×210 cm');
door('door_living', '06_living', [5.6, 3.2], [5.6, 4.1], 0.9, [5.6, 3.2], [6.5, 3.2], 'Door 90×210 cm');
window_('window_bedroom', '02_bedroom', [-0.15, 1.0], [-0.15, 2.4], 1.4, 1.5, 0.9, 'Window 140×150 cm');
window_('window_main_bedroom', '03_main_bedroom', [-0.15, 4.6], [-0.15, 5.8], 1.2, 1.5, 0.9, 'Window 120×150 cm');
window_('balcony_door_bedroom', '03_main_bedroom', [1.2, 7.15], [2.2, 7.15], 1.0, 2.25, 0, 'Balcony door 100×225 cm (glazed door)');
window_('window_kitchen', '05_kitchen', [10.15, 0.8], [10.15, 2.0], 1.2, 1.2, 1.05, 'Window 120×120 cm');
window_('window_living', '06_living', [10.15, 4.0], [10.15, 5.6], 1.6, 1.5, 0.9, 'Window 160×150 cm');
window_('balcony_door_living', '06_living', [7.0, 7.15], [8.6, 7.15], 1.6, 2.25, 0, 'Balcony door 160×225 cm (glazed door)');

// ---- rooms ---------------------------------------------------------------------------

const rect = (x0, y0, x1, y1) => [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)];

function area(polygon) {
  let total = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    total += a.x * b.y - b.x * a.y;
  }
  return Math.abs(total) / 2;
}

function perimeter(polygon) {
  return polygon.reduce((sum, a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
}

// The two narrow rooms have their labels moved off the middle, where the depth
// dimension's figure would sit on them; the bathroom's depth is drawn by its
// right-hand wall for the same reason.
const ROOMS = [
  {id: '01_hall', code: '01', name: 'Entrance hall', englishName: 'Entrance Hall', floorFinish: 'Porcelain tile', polygon: rect(3.5, 0, 5.5, 4.4), color: '#dedbd2',
    label: [4.55, 1.55]},
  {id: '02_bedroom', code: '02', name: 'Bedroom', englishName: 'Bedroom', floorFinish: 'Oak parquet', polygon: rect(0, 0, 3.4, 3.3), color: '#e9e2d6'},
  {id: '03_main_bedroom', code: '03', name: 'Main bedroom', englishName: 'Main Bedroom', floorFinish: 'Oak parquet', polygon: rect(0, 3.4, 3.4, 7.0), color: '#e4ddd0'},
  {id: '04_bathroom', code: '04', name: 'Bathroom', englishName: 'Bathroom', floorFinish: 'Ceramic tile', polygon: rect(3.5, 4.5, 5.5, 7.0), color: '#d9e3ea',
    label: [4.3, 5.65], depthAt: 'right'},
  {id: '05_kitchen', code: '05', name: 'Kitchen', englishName: 'Kitchen', floorFinish: 'Porcelain tile', polygon: rect(5.7, 0, 10.0, 2.9), color: '#e6dde6',
    note: 'It shares one open space with the living room.'},
  {id: '06_living', code: '06', name: 'Living room', englishName: 'Living Room', floorFinish: 'Oak parquet', polygon: rect(5.7, 2.9, 10.0, 7.0), color: '#dfe6dc',
    note: 'It shares one open space with the kitchen.'},
  {id: 'e1_balcony', code: 'E1', name: 'Balcony', englishName: 'Balcony', floorFinish: 'Frost-proof tile', polygon: rect(0.3, 7.3, 9.7, 8.8), color: '#dde4e4',
    note: 'Its open sides have a balustrade.'},
];

/** The openings that open into a room: within a few centimetres of its outline. */
function openingsOf(polygon, type) {
  const xs = polygon.map((q) => q.x);
  const ys = polygon.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs) - 0.35, Math.max(...xs) + 0.35, Math.min(...ys) - 0.35, Math.max(...ys) + 0.35];
  return openings
    .filter((o) => (type === 'window' ? o.type === 'window' : o.type !== 'window'))
    .filter((o) => {
      const cx = (o.start.x + o.end.x) / 2;
      const cy = (o.start.y + o.end.y) / 2;
      return cx > x0 && cx < x1 && cy > y0 && cy < y1;
    })
    .map((o) => o.id);
}

const rooms = ROOMS.map((entry) => {
  const {note, label} = entry;
  const room = {...entry};
  delete room.note;
  delete room.label;
  delete room.depthAt;
  const measured = r2(area(room.polygon));
  const xs = room.polygon.map((q) => q.x);
  const ys = room.polygon.map((q) => q.y);
  return {
    ...room,
    statedArea: measured,
    calculatedArea: measured,
    perimeter: r2(perimeter(room.polygon)),
    labelPosition: label ? p(...label) : p((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2),
    description: `${room.englishName}, ${room.floorFinish.toLowerCase()}, ${measured.toFixed(2)} m². Part of the sample plan.${note ? ` ${note}` : ''}`,
    windows: openingsOf(room.polygon, 'window'),
    doors: openingsOf(room.polygon, 'door'),
    features: [`Floor finish: ${room.floorFinish}`, `Area ${measured.toFixed(2).replace('.', ',')} m²`],
  };
});

// ---- fixtures ------------------------------------------------------------------------

const appliances = [];

/** A fixture by its top-left corner on the plan, its width across and depth down the page. */
function fixture(id, roomId, type, name, x, y, width, height) {
  const kitchen = roomId === '05_kitchen';
  appliances.push({
    id, name, room: kitchen ? 'kitchen' : 'bathroom', roomId, type,
    outlineColor: kitchen ? 'green' : 'orange',
    x: r3(x), y: r3(y), width: r3(width), height: r3(height), rotation: 0,
    details: {notes: `${name}, in the sample plan.`},
  });
}

// The kitchen run along the north wall.
fixture('worktop_1', '05_kitchen', 'counter', 'Kitchen worktop', 6.0, 0, 1.2, 0.6);
fixture('sink', '05_kitchen', 'sink', 'Kitchen sink', 7.2, 0, 0.8, 0.6);
fixture('worktop_2', '05_kitchen', 'counter', 'Kitchen worktop', 8.0, 0, 0.6, 0.6);
fixture('hob', '05_kitchen', 'cooktop', 'Hob', 8.6, 0, 0.6, 0.6);
fixture('worktop_3', '05_kitchen', 'counter', 'Kitchen worktop', 9.2, 0, 0.8, 0.6);
// The bathroom.
fixture('bathtub', '04_bathroom', 'bathtub', 'Bathtub', 3.5, 6.3, 1.7, 0.7);
fixture('washbasin', '04_bathroom', 'vanity_sink', 'Washbasin', 5.05, 4.95, 0.45, 0.6);
fixture('washing_machine', '04_bathroom', 'washing_machine', 'Washing machine', 4.9, 5.62, 0.6, 0.6);
fixture('wc', '04_bathroom', 'toilet', 'Wall-hung WC', 3.5, 5.5, 0.56, 0.35);
fixture('towel_radiator', '04_bathroom', 'towel_radiator', 'Towel radiator', 3.5, 4.7, 0.09, 0.5);

// ---- dimensions --------------------------------------------------------------------

const dimensions = [];
/** As a drawing writes it: centimetres, or millimetres where they are not round. */
const format = (value) => value.toFixed(Math.round(value * 1000) % 10 === 0 ? 2 : 3).replace('.', ',');

/** Each room's width and depth, drawn just inside its top wall and its left (or right) wall. */
for (const room of rooms) {
  const xs = room.polygon.map((q) => q.x);
  const ys = room.polygon.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const inset = Math.min(0.35, (y1 - y0) / 4, (x1 - x0) / 4);
  const depthX = ROOMS.find((spec) => spec.id === room.id).depthAt === 'right' ? x1 - inset : x0 + inset;
  for (const [orientation, p1, p2] of [
    ['horizontal', p(x0, y0 + inset), p(x1, y0 + inset)],
    ['vertical', p(depthX, y0), p(depthX, y1)],
  ]) {
    const value = r3(Math.hypot(p2.x - p1.x, p2.y - p1.y));
    dimensions.push({
      id: `dim_${String(dimensions.length).padStart(2, '0')}`,
      p1, p2, offset: 0, value, formattedValue: format(value), orientation, roomId: room.id,
      description: `${format(value)} on the plan, measured ${value.toFixed(3)} m`,
    });
  }
}

// ---- the plan ------------------------------------------------------------------------

const points = [
  ...rooms.flatMap((room) => room.polygon),
  ...walls.flatMap((wall) => {
    const half = wall.thickness / 2;
    return [wall.start, wall.end].flatMap((q) => [p(q.x - half, q.y - half), p(q.x + half, q.y + half)]);
  }),
];
const xs = points.map((q) => q.x);
const ys = points.map((q) => q.y);
const box = {minX: r3(Math.min(...xs)), maxX: r3(Math.max(...xs)), minY: r3(Math.min(...ys)), maxY: r3(Math.max(...ys))};
const indoors = rooms.filter((room) => room.code !== 'E1');

const plan = {
  apartmentCode: 'Sample flat',
  unitTitle: 'A made-up two-bedroom flat to try the app on',
  rooms,
  walls,
  openings,
  appliances,
  dimensions,
  boundingBox: {...box, width: r3(box.maxX - box.minX), height: r3(box.maxY - box.minY)},
  ceilingHeight: 2.65,
  // Inside the outer walls' outer faces.
  grossArea: r2((10.6 * 7.6)),
  netLivingArea: r2(indoors.reduce((sum, room) => sum + room.calculatedArea, 0)),
  balconyArea: rooms.find((room) => room.code === 'E1').calculatedArea,
};

writeFileSync(OUT, `${JSON.stringify(plan, null, 2)}\n`);
console.log(
  `make-sample-plan: ${rooms.length} rooms, ${walls.length} walls, ${openings.length} openings, ${appliances.length} fixtures, ` +
    `${dimensions.length} dimensions; ${plan.netLivingArea} m² net, ${plan.balconyArea} m² balcony -> ${OUT}`,
);
