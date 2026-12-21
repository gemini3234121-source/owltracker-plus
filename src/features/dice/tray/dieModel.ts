/**
 * The shape of each die and which number is on which face. Pure geometry, no drawing, so it is
 * covered by unit tests (the numbers on a die must really be where the animation says they are).
 *
 * Every model has circumradius 1. A face has a local frame (right, up, normal) that is
 * right-handed, so a number drawn "upright" in that frame reads correctly from outside the die.
 */
import {
  BoxGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  Quaternion,
  TetrahedronGeometry,
  Vector3,
  type BufferGeometry,
} from "three";

export type DieShape = 4 | 6 | 8 | 10 | 12 | 20;
export const MODELED_SHAPES: readonly DieShape[] = [4, 6, 8, 10, 12, 20];
export const isModeled = (sides: number): sides is DieShape => (MODELED_SHAPES as readonly number[]).includes(sides);

export interface Corner {
  point: Vector3;
  number: number;
}

export interface DieFace {
  /** Corners in counter-clockwise order as seen from outside. */
  polygon: Vector3[];
  center: Vector3;
  normal: Vector3;
  right: Vector3;
  up: Vector3;
  /** The face's value: 1..N, or 0..9 on a d10. */
  value: number;
  /** Largest distance from the centre to a corner, in the face plane. */
  radius: number;
  /** Smallest distance from the centre to an edge, as a share of `radius` (how big a number fits). */
  inner: number;
  /** d4 only: the number printed at each corner. */
  corners?: Corner[];
}

export interface DieModel {
  shape: DieShape;
  faces: DieFace[];
  /** Distinct corners of the solid. d4 only (its result is the corner that points up). */
  vertices: { point: Vector3; number: number }[];
}

const Y = new Vector3(0, 1, 0);
const SCREEN_UP = new Vector3(0, 0, -1);
const EPS = 1e-4;

/** Groups the triangles of a convex solid by the plane they lie in and returns each plane's corners. */
export function polygonsOf(geometry: BufferGeometry): Vector3[][] {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const count = (index ? index.count : position.count) / 3;
  const at = (n: number) => new Vector3().fromBufferAttribute(position, index ? index.getX(n) : n);

  const planes: { normal: Vector3; distance: number; points: Vector3[] }[] = [];
  for (let t = 0; t < count; t++) {
    const a = at(t * 3);
    const b = at(t * 3 + 1);
    const c = at(t * 3 + 2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const distance = normal.dot(a);
    let plane = planes.find((p) => p.normal.dot(normal) > 1 - EPS && Math.abs(p.distance - distance) < EPS);
    if (!plane) {
      plane = { normal, distance, points: [] };
      planes.push(plane);
    }
    for (const v of [a, b, c]) if (!plane.points.some((q) => q.distanceTo(v) < EPS)) plane.points.push(v);
  }
  return planes.map((p) => p.points);
}

/** A pentagonal trapezohedron: ten kite faces, the shape of a d10. */
export function d10Polygons(): Vector3[][] {
  const apex = 1;
  const cos36 = Math.cos(Math.PI / 5);
  // This height makes every kite exactly flat (derivation in the unit test).
  const ring = (apex * (1 - cos36)) / (1 + cos36);
  const top = new Vector3(0, apex, 0);
  const bottom = new Vector3(0, -apex, 0);
  const zigzag = Array.from({ length: 10 }, (_, j) => {
    const angle = (j * Math.PI) / 5;
    return new Vector3(Math.cos(angle), j % 2 === 0 ? ring : -ring, Math.sin(angle));
  });
  const p = (j: number) => zigzag[((j % 10) + 10) % 10]!;
  const polygons: Vector3[][] = [];
  for (let i = 0; i < 5; i++) {
    polygons.push([top, p(2 * i), p(2 * i + 1), p(2 * i + 2)]);
    polygons.push([bottom, p(2 * i + 1), p(2 * i + 2), p(2 * i + 3)]);
  }
  return polygons;
}

function polygonsFor(shape: DieShape): Vector3[][] {
  switch (shape) {
    case 4:
      return polygonsOf(new TetrahedronGeometry(1, 0));
    case 6:
      return polygonsOf(new BoxGeometry(1, 1, 1));
    case 8:
      return polygonsOf(new OctahedronGeometry(1, 0));
    case 10:
      return d10Polygons();
    case 12:
      return polygonsOf(new DodecahedronGeometry(1, 0));
    case 20:
      return polygonsOf(new IcosahedronGeometry(1, 0));
  }
}

/** Builds the face frame, orders the corners counter-clockwise and measures the face. */
function makeFace(points: Vector3[], value: number): DieFace {
  const center = points.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(points.length);
  const normal = (() => {
    const n = points[1]!.clone().sub(points[0]!).cross(points[2]!.clone().sub(points[0]!)).normalize();
    return n.dot(center) < 0 ? n.negate() : n; // the solid is centred on the origin, so outward is away from it
  })();
  const reference = Math.abs(normal.y) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  const up = reference.clone().sub(normal.clone().multiplyScalar(reference.dot(normal))).normalize();
  const right = up.clone().cross(normal);

  const flat = (v: Vector3): [number, number] => {
    const d = v.clone().sub(center);
    return [d.dot(right), d.dot(up)];
  };
  const polygon = [...points].sort((a, b) => {
    const [ax, ay] = flat(a);
    const [bx, by] = flat(b);
    return Math.atan2(ay, ax) - Math.atan2(by, bx);
  });

  const coords = polygon.map(flat);
  const radius = Math.max(...coords.map(([x, y]) => Math.hypot(x, y)));
  let nearestEdge = Infinity;
  coords.forEach(([x1, y1], i) => {
    const [x2, y2] = coords[(i + 1) % coords.length]!;
    const length = Math.hypot(x2 - x1, y2 - y1);
    nearestEdge = Math.min(nearestEdge, Math.abs(x1 * y2 - x2 * y1) / length);
  });
  return { polygon, center, normal, right, up, value, radius, inner: nearestEdge / radius };
}

const modelCache = new Map<DieShape, DieModel>();

export function dieModel(shape: DieShape): DieModel {
  const cached = modelCache.get(shape);
  if (cached) return cached;

  const raw = polygonsFor(shape);
  const longest = Math.max(...raw.flat().map((v) => v.length()));
  const scaled = raw.map((polygon) => polygon.map((v) => v.clone().divideScalar(longest)));
  const faces = scaled.map((points, i) => makeFace(points, i + 1));

  const vertices: DieModel["vertices"] = [];
  if (shape === 4) {
    for (const face of faces) {
      for (const v of face.polygon) {
        if (!vertices.some((known) => known.point.distanceTo(v) < EPS)) vertices.push({ point: v.clone(), number: vertices.length + 1 });
      }
    }
    for (const face of faces) {
      face.corners = face.polygon.map((v) => ({ point: v, number: vertices.find((known) => known.point.distanceTo(v) < EPS)!.number }));
    }
  } else {
    // Opposite faces add up to N + 1 (to 9 on a d10, which counts 0..9), like a real die.
    const first = shape === 10 ? 0 : 1;
    const sum = shape === 10 ? 9 : shape + 1;
    const taken = new Set<number>();
    let next = first;
    faces.forEach((face, i) => {
      if (taken.has(i)) return;
      let opposite = -1;
      faces.forEach((other, j) => {
        if (j === i || taken.has(j)) return;
        if (opposite < 0 || other.normal.dot(face.normal) < faces[opposite]!.normal.dot(face.normal)) opposite = j;
      });
      taken.add(i);
      taken.add(opposite);
      face.value = next;
      faces[opposite]!.value = sum - next;
      next++;
    });
  }

  const model: DieModel = { shape, faces, vertices };
  modelCache.set(shape, model);
  return model;
}

/** The face value a roll shows: a d10 counts 0..9 on its faces, so a roll of 10 shows the 0 face. */
export function faceValueOf(shape: DieShape, roll: number): number {
  return shape === 10 ? roll % 10 : roll;
}

/** d100 is two d10: the tens die (00, 10 .. 90) and the units die (0 .. 9). 00 and 0 together mean 100. */
export function splitPercentile(roll: number): { tens: number; units: number } {
  return { tens: roll === 100 ? 0 : Math.floor(roll / 10), units: roll % 10 };
}

/**
 * The rotation that lays the die on the tray with `faceValue` up and its number reading upright
 * (toward the top of the screen), turned by `yaw` radians. A d4 has no top face: it is read at the
 * corner that points up, so that corner is raised instead.
 */
export function orientationFor(model: DieModel, faceValue: number, yaw = 0): Quaternion {
  const turn = new Quaternion().setFromAxisAngle(Y, yaw);

  if (model.shape === 4) {
    const corner = model.vertices.find((v) => v.number === faceValue) ?? model.vertices[0]!;
    const lift = new Quaternion().setFromUnitVectors(corner.point.clone().normalize(), Y);
    return turn.multiply(lift);
  }

  const face = model.faces.find((f) => f.value === faceValue) ?? model.faces[0]!;
  const lift = new Quaternion().setFromUnitVectors(face.normal, Y);
  const up = face.up.clone().applyQuaternion(lift);
  const cross = up.clone().cross(SCREEN_UP);
  const spin = new Quaternion().setFromAxisAngle(Y, Math.atan2(cross.y, up.dot(SCREEN_UP)));
  return turn.multiply(spin).multiply(lift);
}

/** What is printed on a face. */
export type FaceText = "number" | "tens" | "masked" | { fixed: string };

export function faceText(kind: FaceText, value: number): string {
  if (kind === "number") return String(value);
  if (kind === "tens") return value === 0 ? "00" : String(value * 10);
  if (kind === "masked") return "?";
  return kind.fixed;
}

/** Vertex positions and texture coordinates for one die, one atlas cell per face. */
export interface DieGeometryData {
  positions: Float32Array;
  uvs: Float32Array;
  columns: number;
  rows: number;
}

export function atlasLayout(faceCount: number): { columns: number; rows: number } {
  const columns = Math.ceil(Math.sqrt(faceCount));
  return { columns, rows: Math.ceil(faceCount / columns) };
}

/** Where a point of a face lands in the atlas, as a share of its cell (0..1, y up). */
export function cellPoint(face: DieFace, v: Vector3): [number, number] {
  const d = v.clone().sub(face.center);
  return [0.5 + (d.dot(face.right) / face.radius) * 0.5, 0.5 + (d.dot(face.up) / face.radius) * 0.5];
}

export function geometryData(model: DieModel): DieGeometryData {
  const { columns, rows } = atlasLayout(model.faces.length);
  const positions: number[] = [];
  const uvs: number[] = [];
  model.faces.forEach((face, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const push = (v: Vector3) => {
      const [x, y] = cellPoint(face, v);
      positions.push(v.x, v.y, v.z);
      uvs.push((column + x) / columns, 1 - (row + 1 - y) / rows);
    };
    for (let k = 1; k < face.polygon.length - 1; k++) {
      push(face.polygon[0]!);
      push(face.polygon[k]!);
      push(face.polygon[k + 1]!);
    }
  });
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), columns, rows };
}

/**
 * How far below its centre a die reaches when turned by `q` (at circumradius 1): the height its
 * centre needs to keep its lowest corner off the floor. For a die lying on a face this equals the
 * distance from the centre to that face, which is what the tray uses as the resting height.
 */
export function supportOf(model: DieModel): (q: Quaternion) => number {
  const points = model.faces.flatMap((face) => face.polygon);
  const probe = new Vector3();
  return (q) => {
    let lowest = 0;
    for (const point of points) lowest = Math.max(lowest, -probe.copy(point).applyQuaternion(q).y);
    return lowest;
  };
}

/** Distance from the centre to the nearest face: the height of the centre when the die lies still. */
export function inradiusOf(model: DieModel): number {
  return Math.min(...model.faces.map((f) => f.normal.dot(f.center)));
}
