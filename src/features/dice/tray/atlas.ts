/**
 * Paints the texture atlas of a die: one cell per face with the body colour, an outline and the
 * face's number. Separate from the WebGL code so it can be run (and looked at) without a GPU.
 */
import { atlasLayout, cellPoint, faceText, type DieModel, type FaceText } from "./dieModel";

export const CELL = 128;
const BODY = "#3b4156";
const BODY_TENS = "#4b3d5e";
const EDGE = "rgba(200, 208, 235, 0.55)";
const INK = "#eef1fb";
const INK_MASKED = "#f0c860";
const FONT = (size: number) => `600 ${size}px "Roboto", "Noto Sans Thai", sans-serif`;

export function paintAtlas(canvas: HTMLCanvasElement, model: DieModel, text: FaceText): void {
  const { columns, rows } = atlasLayout(model.faces.length);
  canvas.width = columns * CELL;
  canvas.height = rows * CELL;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = text === "tens" ? BODY_TENS : BODY;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const ink = text === "masked" ? INK_MASKED : INK;

  model.faces.forEach((face, i) => {
    const ox = (i % columns) * CELL;
    const oy = Math.floor(i / columns) * CELL;
    const at = (x: number, y: number): [number, number] => [ox + x * CELL, oy + (1 - y) * CELL];

    ctx.beginPath();
    face.polygon.forEach((v, k) => {
      const [px, py] = at(...cellPoint(face, v));
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = ink;
    if (model.shape === 4) {
      // a d4 is read at the corner that points up: its number is printed at every corner, turned toward that corner
      face.corners!.forEach((corner) => {
        const [x, y] = cellPoint(face, corner.point);
        const [px, py] = at(0.5 + (x - 0.5) * 0.62, 0.5 + (y - 0.5) * 0.62);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(x - 0.5, y - 0.5));
        ctx.font = FONT(CELL * 0.27);
        ctx.fillText(text === "masked" ? "?" : String(corner.number), 0, 0);
        ctx.restore();
      });
      return;
    }

    const label = faceText(text, face.value);
    const room = face.inner * CELL; // diameter of the biggest circle that fits in the face
    let size = room * 0.62;
    ctx.font = FONT(size);
    const width = ctx.measureText(label).width;
    if (width > room * 0.9) {
      size *= (room * 0.9) / width;
      ctx.font = FONT(size);
    }
    const [cx, cy] = at(0.5, 0.5);
    ctx.fillText(label, cx, cy);
    if (/^[69]$/.test(label)) ctx.fillRect(cx - size * 0.28, cy + size * 0.58, size * 0.56, Math.max(2, size * 0.06)); // underline so 6 and 9 are told apart
  });
}
