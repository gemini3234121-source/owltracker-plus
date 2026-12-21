import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  MODELED_SHAPES,
  atlasLayout,
  cellPoint,
  d10Polygons,
  dieModel,
  faceText,
  faceValueOf,
  geometryData,
  inradiusOf,
  isModeled,
  orientationFor,
  supportOf,
  splitPercentile,
  type DieShape,
} from "./dieModel";

const FACES: Record<DieShape, number> = { 4: 4, 6: 6, 8: 8, 10: 10, 12: 12, 20: 20 };
const close = (a: Vector3, b: Vector3, digits = 5) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
};

describe("die shapes", () => {
  for (const shape of MODELED_SHAPES) {
    describe(`d${shape}`, () => {
      const model = dieModel(shape);

      it("has the right number of flat, outward-facing faces", () => {
        expect(model.faces).toHaveLength(FACES[shape]);
        for (const face of model.faces) {
          expect(face.normal.length()).toBeCloseTo(1, 6);
          expect(face.normal.dot(face.center)).toBeGreaterThan(0.1); // points away from the middle
          for (const v of face.polygon) expect(Math.abs(face.normal.dot(v.clone().sub(face.center)))).toBeLessThan(1e-6); // flat
          expect(face.polygon.length).toBeGreaterThanOrEqual(3);
        }
      });

      it("fits in a unit sphere and every face frame is right-handed", () => {
        const longest = Math.max(...model.faces.flatMap((f) => f.polygon.map((v) => v.length())));
        expect(longest).toBeCloseTo(1, 6);
        for (const face of model.faces) {
          close(face.right.clone().cross(face.up), face.normal);
          expect(face.inner).toBeGreaterThan(0.2);
          expect(face.inner).toBeLessThanOrEqual(1);
        }
      });

      it("lists each face's corners counter-clockwise seen from outside", () => {
        for (const face of model.faces) {
          let area = 0;
          face.polygon.forEach((a, i) => {
            const b = face.polygon[(i + 1) % face.polygon.length]!;
            area += a.clone().cross(b).dot(face.normal);
          });
          expect(area).toBeGreaterThan(0);
        }
      });

      if (shape !== 4) {
        it("numbers every face once, with opposite faces adding up like a real die", () => {
          const values = model.faces.map((f) => f.value).sort((a, b) => a - b);
          const first = shape === 10 ? 0 : 1;
          expect(values).toEqual(Array.from({ length: shape }, (_, i) => first + i));
          const sum = shape === 10 ? 9 : shape + 1;
          for (const face of model.faces) {
            const opposite = model.faces.reduce((best, f) => (f.normal.dot(face.normal) < best.normal.dot(face.normal) ? f : best));
            expect(face.value + opposite.value).toBe(sum);
          }
        });
      }

      it("turns any requested number face-up and upright", () => {
        const values = shape === 4 ? [1, 2, 3, 4] : model.faces.map((f) => f.value);
        for (const value of values) {
          const q = orientationFor(model, value, 0);
          if (shape === 4) {
            const corner = model.vertices.find((v) => v.number === value)!;
            close(corner.point.clone().normalize().applyQuaternion(q), new Vector3(0, 1, 0));
          } else {
            const face = model.faces.find((f) => f.value === value)!;
            close(face.normal.clone().applyQuaternion(q), new Vector3(0, 1, 0));
            close(face.up.clone().applyQuaternion(q), new Vector3(0, 0, -1));
          }
        }
      });

      it("lies flat on the floor in the pose it is given, whichever face is up", () => {
        const support = supportOf(model);
        const values = shape === 4 ? [1, 2, 3, 4] : model.faces.map((f) => f.value);
        for (const value of values) {
          for (const yaw of [0, 0.7, -2]) expect(support(orientationFor(model, value, yaw))).toBeCloseTo(inradiusOf(model), 6);
        }
      });

      it("reaches lower when tipped on a corner", () => {
        const tipped = orientationFor(model, shape === 4 ? 1 : model.faces[0]!.value).premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.6));
        expect(supportOf(model)(tipped)).toBeGreaterThan(inradiusOf(model) + 1e-3);
      });

      it("adds a yaw turn without changing which face is up", () => {
        const value = shape === 4 ? 3 : model.faces[2]!.value;
        const q = orientationFor(model, value, 1.1);
        if (shape !== 4) {
          const face = model.faces.find((f) => f.value === value)!;
          close(face.normal.clone().applyQuaternion(q), new Vector3(0, 1, 0));
        }
      });

      it("maps every face into its own atlas cell", () => {
        const data = geometryData(model);
        const { columns, rows } = atlasLayout(model.faces.length);
        expect(data.columns).toBe(columns);
        expect(data.rows).toBe(rows);
        const triangles = model.faces.reduce((n, f) => n + f.polygon.length - 2, 0);
        expect(data.positions.length).toBe(triangles * 9);
        expect(data.uvs.length).toBe(triangles * 6);
        for (const uv of data.uvs) {
          expect(uv).toBeGreaterThanOrEqual(-1e-6);
          expect(uv).toBeLessThanOrEqual(1 + 1e-6);
        }
        for (const face of model.faces) {
          for (const v of face.polygon) {
            const [x, y] = cellPoint(face, v);
            expect(x).toBeGreaterThanOrEqual(-1e-6);
            expect(x).toBeLessThanOrEqual(1 + 1e-6);
            expect(y).toBeGreaterThanOrEqual(-1e-6);
            expect(y).toBeLessThanOrEqual(1 + 1e-6);
          }
        }
      });
    });
  }

  it("d4 prints three numbers on every face, each corner number the same on all its faces", () => {
    const model = dieModel(4);
    expect(model.vertices.map((v) => v.number)).toEqual([1, 2, 3, 4]);
    for (const face of model.faces) {
      expect(face.corners!.map((c) => c.number).sort()).toHaveLength(3);
      expect(new Set(face.corners!.map((c) => c.number)).size).toBe(3);
    }
    for (const vertex of model.vertices) {
      const faces = model.faces.filter((f) => f.corners!.some((c) => c.number === vertex.number));
      expect(faces).toHaveLength(3);
    }
  });

  it("the d10 kites are exactly flat", () => {
    for (const polygon of d10Polygons()) {
      expect(polygon).toHaveLength(4);
      const normal = polygon[1]!.clone().sub(polygon[0]!).cross(polygon[2]!.clone().sub(polygon[0]!)).normalize();
      expect(Math.abs(normal.dot(polygon[3]!.clone().sub(polygon[0]!)))).toBeLessThan(1e-9);
    }
  });
});

describe("values", () => {
  it("knows which sizes have a model", () => {
    expect(isModeled(20)).toBe(true);
    expect(isModeled(100)).toBe(false);
    expect(isModeled(3)).toBe(false);
  });

  it("a d10 shows 0 for a roll of 10", () => {
    expect(faceValueOf(10, 10)).toBe(0);
    expect(faceValueOf(10, 7)).toBe(7);
    expect(faceValueOf(20, 20)).toBe(20);
  });

  it("d100 splits into a tens die and a units die", () => {
    expect(splitPercentile(1)).toEqual({ tens: 0, units: 1 });
    expect(splitPercentile(10)).toEqual({ tens: 1, units: 0 });
    expect(splitPercentile(55)).toEqual({ tens: 5, units: 5 });
    expect(splitPercentile(99)).toEqual({ tens: 9, units: 9 });
    expect(splitPercentile(100)).toEqual({ tens: 0, units: 0 });
    for (let roll = 1; roll <= 100; roll++) {
      const { tens, units } = splitPercentile(roll);
      expect(tens * 10 + units || 100).toBe(roll);
    }
  });

  it("prints the right text", () => {
    expect(faceText("number", 7)).toBe("7");
    expect(faceText("tens", 0)).toBe("00");
    expect(faceText("tens", 3)).toBe("30");
    expect(faceText("masked", 3)).toBe("?");
    expect(faceText({ fixed: "37" }, 3)).toBe("37");
  });
});
