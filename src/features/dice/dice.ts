/**
 * Dice rules that do not need Owlbear: who may roll, who may see what, the message shapes,
 * and how a roll is made. Pure functions, so they are covered by unit tests.
 *
 * Visibility modes (what each person at the table gets):
 *   public  everyone sees the dice and the total
 *   private only the DM sees it; nobody else is told a roll happened
 *   hidden  everyone is told "X rolled" and which dice, but only the DM sees the numbers
 *
 * The DM's client makes every roll (a player's roll is a request the DM's client carries out),
 * so a number that must stay secret is never sent to a client that may not see it.
 */
import { LIMITS, evaluate, parseExpression, type DiceTerm, type ExprError, type Keep } from "./expression";

export const VISIBILITIES = ["public", "private", "hidden"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const isVisibility = (v: unknown): v is Visibility => typeof v === "string" && (VISIBILITIES as readonly string[]).includes(v);

/** The dice buttons of the roller (spec section 4.1). Typed expressions may use any size from 2 to 1000. */
export const QUICK_DICE = [4, 6, 8, 12, 20, 100] as const;

export const MAX_HISTORY = 40;
const MAX_NAME = 32;
const MAX_ID = 64;

// ---------------------------------------------------------------------------------------------
// Config (room metadata, DM writes)
// ---------------------------------------------------------------------------------------------

export interface DiceConfig {
  version: 1;
  /** May players roll at all? */
  playersMayRoll: boolean;
  /** The visibility modes a player may choose. Never empty. */
  playerVisibilities: Visibility[];
  /** What the roller starts on. */
  defaultVisibility: Visibility;
}

export function defaultDice(): DiceConfig {
  return { version: 1, playersMayRoll: true, playerVisibilities: ["public"], defaultVisibility: "public" };
}

/** Repairs whatever is stored: missing, wrong types, unknown modes, duplicates. */
export function parseDice(raw: unknown): DiceConfig {
  const fallback = defaultDice();
  if (typeof raw !== "object" || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const listed = Array.isArray(r.playerVisibilities) ? r.playerVisibilities.filter(isVisibility) : [];
  const playerVisibilities = VISIBILITIES.filter((v) => listed.includes(v));
  return {
    version: 1,
    playersMayRoll: typeof r.playersMayRoll === "boolean" ? r.playersMayRoll : fallback.playersMayRoll,
    playerVisibilities: playerVisibilities.length > 0 ? playerVisibilities : fallback.playerVisibilities,
    defaultVisibility: isVisibility(r.defaultVisibility) ? r.defaultVisibility : fallback.defaultVisibility,
  };
}

export type DiceRole = "GM" | "PLAYER";

export function canRoll(config: DiceConfig, role: DiceRole | null): boolean {
  return role === "GM" || (role === "PLAYER" && config.playersMayRoll);
}

export function allowedVisibilities(config: DiceConfig, role: DiceRole | null): Visibility[] {
  if (role === "GM") return [...VISIBILITIES];
  return role === "PLAYER" ? [...config.playerVisibilities] : [];
}

/** The mode a roll really uses: what was asked for if allowed, otherwise the first mode this role may use. */
export function effectiveVisibility(config: DiceConfig, role: DiceRole | null, requested: unknown): Visibility {
  const allowed = allowedVisibilities(config, role);
  if (isVisibility(requested) && allowed.includes(requested)) return requested;
  return allowed.includes(config.defaultVisibility) ? config.defaultVisibility : (allowed[0] ?? "public");
}

export type DiceOp =
  | { kind: "setPlayersMayRoll"; value: boolean }
  | { kind: "setPlayerVisibility"; visibility: Visibility; allowed: boolean }
  | { kind: "setDefaultVisibility"; visibility: Visibility };

export type DiceFailure = "forbidden" | "invalid" | "last-visibility";

export type DiceOpResult = { ok: true; config: DiceConfig } | { ok: false; reason: DiceFailure };

/** Only the DM changes the dice settings. */
export function applyDiceOp(config: DiceConfig, op: DiceOp, actor: { role: DiceRole }): DiceOpResult {
  if (actor.role !== "GM") return { ok: false, reason: "forbidden" };
  switch (op.kind) {
    case "setPlayersMayRoll":
      return typeof op.value === "boolean" ? { ok: true, config: { ...config, playersMayRoll: op.value } } : { ok: false, reason: "invalid" };
    case "setPlayerVisibility": {
      if (!isVisibility(op.visibility) || typeof op.allowed !== "boolean") return { ok: false, reason: "invalid" };
      const set = new Set(config.playerVisibilities);
      if (op.allowed) set.add(op.visibility);
      else set.delete(op.visibility);
      if (set.size === 0) return { ok: false, reason: "last-visibility" };
      return { ok: true, config: { ...config, playerVisibilities: VISIBILITIES.filter((v) => set.has(v)) } };
    }
    case "setDefaultVisibility":
      return isVisibility(op.visibility) ? { ok: true, config: { ...config, defaultVisibility: op.visibility } } : { ok: false, reason: "invalid" };
  }
}

// ---------------------------------------------------------------------------------------------
// Rolls and messages
// ---------------------------------------------------------------------------------------------

/** Who rolled. `id` is the Owlbear player id (from Owlbear, never from a message body). */
export interface Roller {
  id: string;
  name: string;
}

/** A complete roll, with every number. */
export interface RollRecord {
  id: string;
  at: number;
  by: Roller;
  visibility: Visibility;
  expression: string;
  total: number;
  terms: DiceTerm[];
  /**
   * Seed of the physics roll that produced the dice. Anyone who has it can replay the roll exactly,
   * so it is only ever sent with rolls everyone may see (and kept on the DM's own client otherwise).
   * Absent when the dice were rolled without physics.
   */
  seed?: number;
}

/** What a client that may not see the numbers gets: who rolled and which dice, nothing else. */
export interface MaskedRoll {
  id: string;
  at: number;
  by: Roller;
  dice: number[];
}

export type RollMessage = ({ view: "full" } & RollRecord) | ({ view: "masked" } & MaskedRoll);

export interface RollDeps {
  rollDie: (sides: number) => number;
  now: () => number;
  makeId: () => string;
  /** Seed of the physics roll the dice values come from, if any. */
  seed?: number;
}

export type MakeRollResult = { ok: true; roll: RollRecord } | { ok: false; error: ExprError };

/** Parses the expression, rolls the dice and packages the result. The numbers are final here; nothing later changes them. */
export function makeRoll(expression: string, by: Roller, visibility: Visibility, deps: RollDeps): MakeRollResult {
  const parsed = parseExpression(expression);
  if (!parsed.ok) return parsed;
  const outcome = evaluate(parsed.value, deps.rollDie);
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    roll: {
      id: deps.makeId(),
      at: deps.now(),
      by: { id: by.id, name: cleanName(by.name) },
      visibility,
      expression: parsed.value.source,
      total: outcome.total,
      terms: outcome.terms,
      ...(deps.seed !== undefined ? { seed: deps.seed } : {}),
    },
  };
}

function cleanName(name: string): string {
  const trimmed = name.trim().slice(0, MAX_NAME);
  return trimmed === "" ? "?" : trimmed;
}

/** One die size per die rolled, e.g. 2d6 + 1d20 gives [6, 6, 20]. */
export function diceOf(terms: readonly DiceTerm[]): number[] {
  return terms.flatMap((term) => Array.from({ length: term.count }, () => term.sides)).slice(0, LIMITS.maxDiceTotal);
}

export function maskRoll(roll: RollRecord): MaskedRoll {
  return { id: roll.id, at: roll.at, by: roll.by, dice: diceOf(roll.terms) };
}

export type SendDestination = "ALL" | "REMOTE" | "LOCAL";
export interface PlannedSend {
  destination: SendDestination;
  message: RollMessage;
}

/**
 * Who receives what. LOCAL is this client only (its popover and background page); REMOTE is every other player.
 * Anything that carries numbers goes to LOCAL (the DM) unless the roll is public.
 */
export function planSends(roll: RollRecord): PlannedSend[] {
  const full: RollMessage = { view: "full", ...roll };
  switch (roll.visibility) {
    case "public":
      return [{ destination: "ALL", message: full }];
    case "hidden":
      return [
        { destination: "REMOTE", message: { view: "masked", ...maskRoll(roll) } },
        { destination: "LOCAL", message: full },
      ];
    case "private":
      return [{ destination: "LOCAL", message: full }];
  }
}

// ---------------------------------------------------------------------------------------------
// Validation of anything that arrives from another client or from storage
// ---------------------------------------------------------------------------------------------

const idOk = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_ID;
const intIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

function parseRoller(raw: unknown): Roller | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!idOk(r.id) || typeof r.name !== "string") return null;
  return { id: r.id, name: cleanName(r.name) };
}

/** undefined = no keep rule, null = a keep rule that is not valid. */
function parseKeep(raw: unknown, count: number): Keep | undefined | null {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null) return null;
  const k = raw as Record<string, unknown>;
  if ((k.mode !== "h" && k.mode !== "l") || !intIn(k.count, 1, count)) return null;
  return { mode: k.mode, count: k.count };
}

function parseTerms(raw: unknown): DiceTerm[] | null {
  if (!Array.isArray(raw) || raw.length > LIMITS.maxDiceTotal) return null;
  const terms: DiceTerm[] = [];
  let dice = 0;
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) return null;
    const e = entry as Record<string, unknown>;
    if (!intIn(e.sides, LIMITS.minSides, LIMITS.maxSides) || !intIn(e.count, 1, LIMITS.maxDicePerTerm)) return null;
    if (!Array.isArray(e.rolls) || e.rolls.length !== e.count) return null;
    const sides = e.sides;
    if (!e.rolls.every((roll) => intIn(roll, 1, sides))) return null;
    const keep = parseKeep(e.keep, e.count);
    if (keep === null) return null;
    dice += e.count;
    const rolls = [...(e.rolls as number[])];
    terms.push(keep ? { count: e.count, sides, rolls, keep } : { count: e.count, sides, rolls });
  }
  return dice <= LIMITS.maxDiceTotal ? terms : null;
}

export function parseRollMessage(raw: unknown): RollMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const by = parseRoller(r.by);
  if (!idOk(r.id) || !by || typeof r.at !== "number" || !Number.isFinite(r.at)) return null;

  if (r.view === "masked") {
    if (!Array.isArray(r.dice) || r.dice.length > LIMITS.maxDiceTotal) return null;
    if (!r.dice.every((s) => intIn(s, LIMITS.minSides, LIMITS.maxSides))) return null;
    return { view: "masked", id: r.id, at: r.at, by, dice: [...(r.dice as number[])] };
  }
  if (r.view !== "full") return null;
  const terms = parseTerms(r.terms);
  if (
    !terms ||
    !isVisibility(r.visibility) ||
    typeof r.expression !== "string" ||
    r.expression.length === 0 ||
    r.expression.length > LIMITS.maxLength ||
    typeof r.total !== "number" ||
    !Number.isFinite(r.total)
  ) {
    return null;
  }
  if (r.seed !== undefined && !intIn(r.seed, 0, 0xffffffff)) return null;
  return {
    view: "full",
    id: r.id,
    at: r.at,
    by,
    visibility: r.visibility,
    expression: r.expression,
    total: r.total,
    terms,
    ...(r.seed !== undefined ? { seed: r.seed as number } : {}),
  };
}

/** What a player sends the DM's client: the expression and the mode they would like. No numbers. */
export interface RollRequest {
  opId: string;
  expression: string;
  visibility: Visibility;
}

export function parseRollRequest(raw: unknown): RollRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!idOk(r.opId) || typeof r.expression !== "string" || r.expression.length > LIMITS.maxLength || !isVisibility(r.visibility)) return null;
  return { opId: r.opId, expression: r.expression, visibility: r.visibility };
}

// ---------------------------------------------------------------------------------------------
// Building an expression from the dice buttons
// ---------------------------------------------------------------------------------------------

/** Matches one plain "NdS" group (not one with a keep rule, not a longer number such as d100 when looking for d10). */
const groupPattern = (sides: number) => new RegExp(`(^|[+\\-*/(]\\s*)(\\d*)d${sides}(?![\\d%kK])`, "i");

/** Adds one die: "2d6" + d6 gives "3d6", "2d6" + d8 gives "2d6 + 1d8". */
export function addDie(expression: string, sides: number): string {
  const trimmed = expression.trim();
  if (trimmed === "") return `1d${sides}`;
  const match = groupPattern(sides).exec(trimmed);
  if (match) {
    const count = match[2] === "" ? 1 : Number(match[2]);
    if (count >= LIMITS.maxDicePerTerm) return trimmed;
    const start = match.index + match[1]!.length;
    return `${trimmed.slice(0, start)}${count + 1}d${sides}${trimmed.slice(start + match[2]!.length + 1 + String(sides).length)}`;
  }
  return `${trimmed} + 1d${sides}`;
}

/** Takes one die away: "3d6 + 1d8" - d8 gives "3d6", "2d6" - d6 gives "1d6". Anything it cannot take away cleanly is left alone. */
export function removeDie(expression: string, sides: number): string {
  const trimmed = expression.trim();
  const match = groupPattern(sides).exec(trimmed);
  if (!match) return trimmed;
  const count = match[2] === "" ? 1 : Number(match[2]);
  const start = match.index + match[1]!.length;
  const end = start + match[2]!.length + 1 + String(sides).length;
  if (count > 1) return `${trimmed.slice(0, start)}${count - 1}d${sides}${trimmed.slice(end)}`;
  const lead = match[1]!.trim();
  if (lead === "+" || lead === "-") return `${trimmed.slice(0, match.index)}${trimmed.slice(end)}`.replace(/\s+/g, " ").trim();
  if (lead === "") return trimmed.slice(end).replace(/^\s*\+\s*/, "").trim();
  return trimmed;
}

/** How many dice of each size the expression has (for the badges on the dice buttons). Dice with a keep rule count in full. */
export function diceCounts(expression: string): Map<number, number> {
  const counts = new Map<number, number>();
  const parsed = parseExpression(expression);
  if (!parsed.ok) return counts;
  for (const die of parsed.value.dice) counts.set(die.sides, (counts.get(die.sides) ?? 0) + die.count);
  return counts;
}

/** One entry per die in the expression, in reading order (for the dice shown resting on the tray before a roll). */
export function diceSidesOf(expression: string, limit: number = LIMITS.maxDiceTotal): number[] {
  const parsed = parseExpression(expression);
  if (!parsed.ok) return [];
  return parsed.value.dice.flatMap((die) => Array.from({ length: die.count }, () => die.sides)).slice(0, limit);
}

export type Advantage = "none" | "adv" | "dis";

/**
 * Advantage / disadvantage: every plain d20 group rolls one extra die and keeps the highest (adv) or
 * lowest (dis) of them, so "1d20 + 5" becomes "2d20kh1 + 5". Groups that already have a keep rule are left alone.
 */
export function applyAdvantage(expression: string, mode: Advantage): string {
  if (mode === "none") return expression;
  return expression.replace(/(\d*)d20(?![\d%kK])/gi, (whole, digits: string) => {
    const count = digits === "" ? 1 : Number(digits);
    return count + 1 > LIMITS.maxDicePerTerm ? whole : `${count + 1}d20k${mode === "adv" ? "h" : "l"}${count}`;
  });
}

/** Adds a flat modifier at the end: "2d6" with 3 gives "2d6 + 3", with -2 gives "2d6 - 2". */
export function withModifier(expression: string, modifier: number): string {
  const trimmed = expression.trim();
  if (trimmed === "" || modifier === 0) return trimmed;
  return `${trimmed} ${modifier < 0 ? "-" : "+"} ${Math.abs(modifier)}`;
}
