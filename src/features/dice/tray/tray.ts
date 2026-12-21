/**
 * The dice tray: draws dice with three.js.
 *
 * Dice stay on the tray. Choosing dice puts them there at rest (a preview) in fixed places; rolling
 * plays a physics roll (physics/sim.ts) with the dice jumping from those places, bouncing off the
 * walls and each other and coming to rest on whatever faces they land on. The roll is a pure
 * function of its seed, so this client simulates it again from the seed in the roll message and
 * sees exactly what the DM's client saw. Dice never change size: crowd them and they crowd.
 *
 * Math.random below only picks cosmetic things: how a newly chosen die falls and the faces of the
 * preview dice (nothing has been rolled yet), and the throw of a masked roll (whose numbers nobody
 * but the DM knows).
 */
import {
  AmbientLight,
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { RollMessage } from "../dice";
import { DT, readTop, simulateRoll, type SimResult } from "../physics/sim";
import { DIE_RADIUS, FLOOR_DEPTH, FLOOR_WIDTH, restSlot } from "../physics/world";
import { paintAtlas } from "./atlas";
import { dieModel, geometryData, inradiusOf, orientationFor, supportOf, type DieModel, type DieShape, type FaceText } from "./dieModel";
import { MAX_TRAY_DICE, bodyCountOf } from "./trayLimit";
import { planDrop, poseOf, type DropPlan } from "./trayMath";
import { piecesOf, previewPieces, trayRollOf, type Piece } from "./trayRoll";

const FOV = 32;
const DROPPED_OPACITY = 0.38;
const SETTLE_TWEEN_MS = 260;
const CORRECTION_MS = 260;

const textKey = (text: FaceText): string => (typeof text === "string" ? text : `fixed:${text.fixed}`);
const sameLook = (a: FaceText, b: FaceText): boolean => textKey(a) === textKey(b);
const randomQuaternion = (): Quaternion => {
  const axis = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
  return new Quaternion().setFromAxisAngle(axis, Math.random() * Math.PI * 2);
};

interface Tween {
  from: Vector3;
  to: Vector3;
  start: number;
}

interface Die {
  piece: Piece;
  model: DieModel;
  support: (q: Quaternion) => number;
  restY: number;
  mesh: Mesh;
  material: MeshStandardMaterial;
  shadow: Mesh;
  shadowMaterial: MeshBasicMaterial;
  pos: Vector3;
  quat: Quaternion;
  drop: DropPlan | null;
  dropStart: number;
  tween: Tween | null;
  /** x y z qx qy qz qw per step of the physics roll being played. */
  frames: Float32Array | null;
  /** If a replay ever ends on a different face than the roll says, the die is turned onto the right one. */
  correction: { to: Quaternion; start: number } | null;
}

export class DiceTray {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  private readonly geometries = new Map<DieShape, BufferGeometry>();
  private readonly textures = new Map<string, CanvasTexture>();
  private readonly shadowTexture: CanvasTexture;
  private readonly shadowGeometry = new PlaneGeometry(1, 1);
  private dice: Die[] = [];
  private onSettled: (() => void) | null = null;
  private playback: { start: number; steps: number } | null = null;
  private running = false;
  private frame = 0;
  private disposed = false;

  /** Throws if the browser cannot create a WebGL context; the caller then falls back to a flat display. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);

    this.scene.add(new AmbientLight(0xffffff, 1.5));
    const sun = new DirectionalLight(0xffffff, 2.6);
    sun.position.set(-3, 9, 5);
    this.scene.add(sun);

    this.camera.up.set(0, 0, -1); // the top of the screen is -z, so numbers read upright
    this.shadowTexture = this.makeShadowTexture();
    this.resize(canvas.clientWidth || 300, canvas.clientHeight || 375);
  }

  /** Match the canvas to its box; the whole floor is always in view. */
  resize(width: number, height: number): void {
    if (this.disposed || width < 2 || height < 2) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const half = Math.tan((FOV * Math.PI) / 360);
    this.camera.aspect = aspect;
    this.camera.position.set(0, Math.max(FLOOR_WIDTH / 2 / (half * aspect), FLOOR_DEPTH / 2 / half) * 1.03, 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  /** The dice of a formula, lying on the tray before they are rolled. Dice already there stay where they are. */
  setPreview(sides: readonly number[]): void {
    if (this.disposed || this.playback) return;
    const wanted = previewPieces(sides);
    const total = Math.min(bodyCountOf(sides), MAX_TRAY_DICE);
    const spare = [...this.dice];
    const next: Die[] = [];
    const added = new Set<Die>();

    for (const piece of wanted) {
      const at = spare.findIndex((d) => d.piece.shape === piece.shape && sameLook(d.piece.text, piece.text));
      if (at >= 0) {
        const die = spare.splice(at, 1)[0]!;
        die.piece = { ...die.piece, dropped: false };
        die.frames = null;
        die.correction = null;
        this.look(die);
        next.push(die);
      } else {
        const die = this.createDie(piece, new Vector3(0, 0, 0), randomQuaternion());
        added.add(die);
        next.push(die);
      }
    }
    spare.forEach((die) => this.removeDie(die));
    this.dice = next;

    const now = performance.now();
    next.forEach((die, i) => {
      const slot = restSlot(i, total);
      const to = new Vector3(slot.x, die.restY, slot.z);
      if (added.has(die)) {
        // a die that was just chosen falls onto its place and tumbles to a stop
        die.pos.copy(to);
        die.drop = planDrop({
          at: slot,
          scale: DIE_RADIUS,
          restY: die.restY,
          q0: die.quat,
          target: orientationFor(die.model, die.piece.faceValue, (Math.random() - 0.5) * 1.2),
          support: die.support,
          rand: Math.random,
        });
        die.dropStart = now;
      } else {
        die.tween = { from: die.pos.clone(), to, start: now };
        die.drop = null;
      }
    });
    this.kick();
    this.draw();
  }

  /**
   * Plays a roll. A roll with a seed is simulated again here and played back; a roll without one
   * (or `animate` off) just shows the dice lying where they ended. A masked roll is thrown with a
   * made-up seed and every face shows "?": nothing here knows its numbers.
   */
  show(message: RollMessage, animate: boolean, onSettled?: () => void): void {
    if (this.disposed) return;
    const pieces = piecesOf(trayRollOf(message));
    this.onSettled = onSettled ?? null;
    this.playback = null;

    const reuse = this.dice.length === pieces.length && this.dice.every((d, i) => d.piece.shape === pieces[i]!.shape);
    if (!reuse) {
      this.dice.forEach((die) => this.removeDie(die));
      this.dice = [];
    }
    pieces.forEach((piece, i) => {
      let die = this.dice[i];
      if (!die) {
        const slot = restSlot(i, pieces.length);
        die = this.createDie(piece, new Vector3(slot.x, 0, slot.z), randomQuaternion());
        this.dice.push(die);
      }
      die.piece = piece;
      die.drop = null;
      die.tween = null;
      die.correction = null;
      die.frames = null;
      this.look(die);
    });

    const seed = message.view === "full" ? message.seed : (Math.random() * 0x1_0000_0000) >>> 0;
    let simulated: SimResult | null = null;
    if (seed !== undefined && pieces.length > 0) {
      try {
        simulated = simulateRoll(seed, pieces.map((p) => p.shape));
      } catch (error) {
        console.warn("[OwlTracker+] could not play the roll, showing where the dice ended", error);
      }
    }

    if (!simulated) {
      // no physics for this roll: the dice simply lie in their places showing the numbers
      pieces.forEach((piece, i) => {
        const die = this.dice[i]!;
        const slot = restSlot(i, pieces.length);
        die.quat.copy(orientationFor(die.model, piece.faceValue, (Math.random() - 0.5) * 1.4));
        this.apply(die, new Vector3(slot.x, die.restY, slot.z));
      });
      this.settle();
      return;
    }

    this.dice.forEach((die, i) => {
      die.frames = simulated!.frames[i]!;
      const f = die.frames;
      const last = f.length - 7;
      const finalQuat = new Quaternion(f[last + 3], f[last + 4], f[last + 5], f[last + 6]);
      const readsAs = readTop(die.model, finalQuat).value;
      const trusted = die.piece.text === "number" || die.piece.text === "tens";
      // the same seed gives the same roll on every machine; if a machine ever disagrees, the die is turned onto the right face at the end
      if (trusted && readsAs !== die.piece.faceValue) {
        die.correction = { to: orientationFor(die.model, die.piece.faceValue, (Math.random() - 0.5) * 1.4), start: 0 };
      }
    });
    const steps = simulated.steps;

    if (!animate) {
      this.dice.forEach((die) => this.poseAtStep(die, steps));
      this.dice.forEach((die) => {
        if (die.correction) die.quat.copy(die.correction.to);
        this.apply(die, die.pos);
      });
      this.settle();
      return;
    }
    this.playback = { start: performance.now(), steps };
    this.dice.forEach((die) => this.poseAtStep(die, 0));
    this.kick();
    this.draw();
  }

  clear(): void {
    this.onSettled = null;
    this.playback = null;
    this.dice.forEach((die) => this.removeDie(die));
    this.dice = [];
    this.draw();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.dice.forEach((die) => this.removeDie(die));
    this.dice = [];
    this.geometries.forEach((g) => g.dispose());
    this.textures.forEach((t) => t.dispose());
    this.shadowTexture.dispose();
    this.shadowGeometry.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------------------------------

  private kick(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    let active = false;
    for (const die of this.dice) active = this.step(die, now) || active;
    this.draw();
    if (active) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.running = false;
    if (this.playback) {
      this.playback = null;
      this.settle();
    }
  };

  /** Advances one die; true while it is still moving. */
  private step(die: Die, now: number): boolean {
    if (this.playback && die.frames) {
      const stepsElapsed = Math.max(0, (now - this.playback.start) / 1000 / DT);
      const last = die.frames.length / 7 - 1;
      if (stepsElapsed < last) {
        this.poseAtStep(die, stepsElapsed);
        return true;
      }
      this.poseAtStep(die, last);
      if (die.correction) {
        if (die.correction.start === 0) die.correction.start = now;
        const k = Math.min(1, (now - die.correction.start) / CORRECTION_MS);
        die.quat.slerp(die.correction.to, k);
        this.apply(die, die.pos);
        if (k < 1) return true;
        die.quat.copy(die.correction.to);
        die.correction = null;
      }
      return false;
    }
    if (die.drop) {
      const progress = (now - die.dropStart) / (die.drop.duration * 1000);
      const pose = poseOf(die.drop, progress);
      die.quat.copy(pose.q);
      this.apply(die, new Vector3(pose.x, pose.y, pose.z));
      if (progress >= 1) {
        die.drop = null;
        return false;
      }
      return true;
    }
    if (die.tween) {
      const k = Math.min(1, (now - die.tween.start) / SETTLE_TWEEN_MS);
      this.apply(die, die.tween.from.clone().lerp(die.tween.to, 1 - (1 - k) ** 3));
      if (k >= 1) die.tween = null;
      return k < 1;
    }
    return false;
  }

  /** Puts a die where the physics roll had it at a (possibly fractional) step. */
  private poseAtStep(die: Die, step: number): void {
    const f = die.frames!;
    const last = f.length / 7 - 1;
    const i = Math.min(last, Math.floor(step));
    const j = Math.min(last, i + 1);
    const k = Math.min(1, step - i);
    const a = i * 7;
    const b = j * 7;
    const position = new Vector3(f[a]! + (f[b]! - f[a]!) * k, f[a + 1]! + (f[b + 1]! - f[a + 1]!) * k, f[a + 2]! + (f[b + 2]! - f[a + 2]!) * k);
    const out: number[] = [0, 0, 0, 0];
    Quaternion.slerpFlat(out, 0, f as unknown as number[], a + 3, f as unknown as number[], b + 3, k);
    die.quat.set(out[0]!, out[1]!, out[2]!, out[3]!);
    this.apply(die, position);
  }

  private apply(die: Die, position: Vector3): void {
    die.pos.copy(position);
    die.mesh.position.copy(position);
    die.mesh.quaternion.copy(die.quat);
    const height = Math.max(0, position.y - die.restY);
    die.shadow.position.set(position.x, 0.01, position.z);
    die.shadow.scale.setScalar(DIE_RADIUS * 2.7 * (1 + height * 0.25));
    die.shadowMaterial.opacity = (die.piece.dropped && !this.playback ? DROPPED_OPACITY : 1) * (0.85 / (1 + height * 1.6));
  }

  /** Everything has landed: dim the dice a keep rule threw away and tell the caller. */
  private settle(): void {
    for (const die of this.dice) {
      if (die.piece.dropped) {
        die.material.transparent = true;
        die.material.opacity = DROPPED_OPACITY;
        die.material.needsUpdate = true;
      }
      this.apply(die, die.pos);
    }
    this.draw();
    const callback = this.onSettled;
    this.onSettled = null;
    callback?.();
  }

  private draw(): void {
    if (!this.disposed) this.renderer.render(this.scene, this.camera);
  }

  private createDie(piece: Piece, position: Vector3, quat: Quaternion): Die {
    const model = dieModel(piece.shape);
    const material = new MeshStandardMaterial({ map: this.texture(piece.shape, piece.text), roughness: 0.42, metalness: 0.12 });
    const mesh = new Mesh(this.geometry(piece.shape), material);
    mesh.scale.setScalar(DIE_RADIUS);
    const shadowMaterial = new MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false, color: 0x000000 });
    const shadow = new Mesh(this.shadowGeometry, shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    this.scene.add(mesh, shadow);
    const restY = DIE_RADIUS * inradiusOf(model);
    const die: Die = {
      piece,
      model,
      support: supportOf(model),
      restY,
      mesh,
      material,
      shadow,
      shadowMaterial,
      pos: position.clone(),
      quat: quat.clone(),
      drop: null,
      dropStart: 0,
      tween: null,
      frames: null,
      correction: null,
    };
    this.apply(die, new Vector3(position.x, restY, position.z));
    return die;
  }

  private removeDie(die: Die): void {
    this.scene.remove(die.mesh, die.shadow);
    die.material.dispose();
    die.shadowMaterial.dispose();
  }

  /** Gives the die the texture and opacity its piece asks for. */
  private look(die: Die): void {
    die.material.map = this.texture(die.piece.shape, die.piece.text);
    die.material.transparent = false;
    die.material.opacity = 1;
    die.material.needsUpdate = true;
  }

  private geometry(shape: DieShape): BufferGeometry {
    let geometry = this.geometries.get(shape);
    if (!geometry) {
      const data = geometryData(dieModel(shape));
      geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(data.positions, 3));
      geometry.setAttribute("uv", new Float32BufferAttribute(data.uvs, 2));
      geometry.computeVertexNormals(); // not indexed, so every face is flat
      this.geometries.set(shape, geometry);
    }
    return geometry;
  }

  private texture(shape: DieShape, text: FaceText): CanvasTexture {
    const key = `${shape}|${textKey(text)}`;
    let texture = this.textures.get(key);
    if (!texture) {
      const canvas = document.createElement("canvas");
      paintAtlas(canvas, dieModel(shape), text);
      texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      this.textures.set(key, texture);
    }
    return texture;
  }

  private makeShadowTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    gradient.addColorStop(0, "rgba(0,0,0,0.6)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    return new CanvasTexture(canvas);
  }
}
