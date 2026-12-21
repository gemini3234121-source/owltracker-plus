/**
 * Dice expressions: "1d20", "2d8 + 4", "(1d6 + 2) * 2".
 *
 * This is a small hand-written parser and evaluator. It never uses eval() or Function(), and it
 * only understands what is listed here, so nothing a player types can run code:
 *   numbers, NdM dice (N optional, M a number or %), + - * /, unary - and +, parentheses,
 *   and keep-highest / keep-lowest on a dice group: 2d20kh1 (advantage), 2d20kl1 (disadvantage), 4d6kh3.
 * Pure: the random source is passed in, so the whole file is testable.
 */

export const LIMITS = {
  maxLength: 80,
  maxTokens: 60,
  maxDepth: 8,
  maxDicePerTerm: 50,
  maxDiceTotal: 100,
  minSides: 2,
  maxSides: 1000,
  /** Intermediate and final values beyond this are refused, which also keeps every number exact. */
  maxAbsValue: 1_000_000_000,
} as const;

export type ExprError =
  | "empty"
  | "too-long"
  | "syntax"
  | "too-complex"
  | "too-many-dice"
  | "bad-count"
  | "bad-sides"
  | "div-zero"
  | "too-large";

/** The dice rolled for one NdM in the expression, in the order they were evaluated. */
export interface DiceTerm {
  count: number;
  sides: number;
  rolls: number[];
  /** Only the highest (h) or lowest (l) `count` dice of the group count toward the total. */
  keep?: Keep;
}

export interface Keep {
  mode: "h" | "l";
  count: number;
}

/** Which of a group's dice count toward the total (all of them unless the group has a keep rule). Ties keep the earlier die. */
export function keptFlags(term: DiceTerm): boolean[] {
  if (!term.keep) return term.rolls.map(() => true);
  const { mode, count } = term.keep;
  const order = term.rolls
    .map((value, index) => ({ value, index }))
    .sort((a, b) => (mode === "h" ? b.value - a.value : a.value - b.value) || a.index - b.index);
  const kept = new Set(order.slice(0, count).map((entry) => entry.index));
  return term.rolls.map((_, index) => kept.has(index));
}

type Node =
  | { t: "num"; v: number }
  | { t: "dice"; index: number }
  | { t: "neg"; a: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/"; a: Node; b: Node };

type Token =
  | { k: "num"; v: number }
  | { k: "dice"; count: number; sides: number; keep?: Keep }
  | { k: "op"; v: "+" | "-" | "*" | "/" | "(" | ")" };

class Fail extends Error {
  constructor(readonly kind: ExprError) {
    super(kind);
  }
}

export interface ParsedExpression {
  /** The text with spaces tidied, used for display. */
  source: string;
  ast: Node;
  /** Every NdM in the expression, in reading order. */
  dice: { count: number; sides: number; keep?: Keep }[];
}

export type ParseOutcome = { ok: true; value: ParsedExpression } | { ok: false; error: ExprError };

const isDigit = (c: string | undefined): c is string => c !== undefined && c >= "0" && c <= "9";
const isD = (c: string | undefined): boolean => c === "d" || c === "D";

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  const readInt = (): string => {
    let digits = "";
    while (isDigit(text[i])) digits += text[i++];
    return digits;
  };

  /** After the "d": the number of sides, or % meaning 100. */
  const readSides = (): number => {
    if (text[i] === "%") {
      i++;
      return 100;
    }
    const digits = readInt();
    if (digits === "" || digits.length > 4) throw new Fail(digits === "" ? "syntax" : "bad-sides");
    const sides = Number(digits);
    if (sides < LIMITS.minSides || sides > LIMITS.maxSides) throw new Fail("bad-sides");
    return sides;
  };

  /** After the sides: an optional "kh" / "kl" with how many dice to keep (default 1). */
  const readKeep = (count: number): Keep | undefined => {
    if (text[i] !== "k" && text[i] !== "K") return undefined;
    i++;
    const mode = text[i]?.toLowerCase();
    if (mode !== "h" && mode !== "l") throw new Fail("syntax");
    i++;
    const digits = readInt();
    const keep = digits === "" ? 1 : Number(digits);
    if (digits.length > 2 || keep < 1 || keep > count) throw new Fail("bad-count");
    return { mode, count: keep };
  };

  const pushDice = (count: number) => {
    if (count < 1 || count > LIMITS.maxDicePerTerm) throw new Fail("bad-count");
    const sides = readSides();
    const keep = readKeep(count);
    tokens.push(keep ? { k: "dice", count, sides, keep } : { k: "dice", count, sides });
  };

  while (i < text.length) {
    const c = text[i]!;
    if (c === " " || c === "\t") {
      i++;
    } else if (c === "+" || c === "-" || c === "*" || c === "/" || c === "(" || c === ")") {
      tokens.push({ k: "op", v: c });
      i++;
    } else if (isD(c)) {
      i++;
      pushDice(1);
    } else if (isDigit(c)) {
      const whole = readInt();
      if (isD(text[i])) {
        i++;
        if (whole.length > 3) throw new Fail("bad-count");
        pushDice(Number(whole));
      } else {
        let literal = whole;
        if (text[i] === "." && isDigit(text[i + 1])) {
          i++;
          literal += `.${readInt()}`;
        }
        if (literal.length > 9) throw new Fail("too-large");
        tokens.push({ k: "num", v: Number(literal) });
      }
    } else {
      throw new Fail("syntax");
    }
    if (tokens.length > LIMITS.maxTokens) throw new Fail("too-complex");
  }
  return tokens;
}

function buildAst(tokens: readonly Token[]): { ast: Node; dice: { count: number; sides: number; keep?: Keep }[] } {
  let pos = 0;
  let depth = 0;
  const dice: { count: number; sides: number; keep?: Keep }[] = [];

  const peekOp = (): string | undefined => {
    const token = tokens[pos];
    return token?.k === "op" ? token.v : undefined;
  };

  const enter = () => {
    if (++depth > LIMITS.maxDepth) throw new Fail("too-complex");
  };

  function expr(): Node {
    enter();
    let left = term();
    for (let op = peekOp(); op === "+" || op === "-"; op = peekOp()) {
      pos++;
      left = { t: "bin", op, a: left, b: term() };
    }
    depth--;
    return left;
  }

  function term(): Node {
    let left = unary();
    for (let op = peekOp(); op === "*" || op === "/"; op = peekOp()) {
      pos++;
      left = { t: "bin", op, a: left, b: unary() };
    }
    return left;
  }

  function unary(): Node {
    const op = peekOp();
    if (op === "-" || op === "+") {
      pos++;
      enter();
      const inner = unary();
      depth--;
      return op === "-" ? { t: "neg", a: inner } : inner;
    }
    return primary();
  }

  function primary(): Node {
    const token = tokens[pos++];
    if (!token) throw new Fail("syntax");
    if (token.k === "num") return { t: "num", v: token.v };
    if (token.k === "dice") {
      dice.push(token.keep ? { count: token.count, sides: token.sides, keep: token.keep } : { count: token.count, sides: token.sides });
      return { t: "dice", index: dice.length - 1 };
    }
    if (token.v !== "(") throw new Fail("syntax");
    const inner = expr();
    const close = tokens[pos++];
    if (!close || close.k !== "op" || close.v !== ")") throw new Fail("syntax");
    return inner;
  }

  const ast = expr();
  if (pos !== tokens.length) throw new Fail("syntax");
  return { ast, dice };
}

export function parseExpression(text: string): ParseOutcome {
  try {
    if (text.length > LIMITS.maxLength) throw new Fail("too-long");
    const source = text.trim().replace(/\s+/g, " ");
    if (source === "") throw new Fail("empty");
    const { ast, dice } = buildAst(tokenize(source));
    if (dice.reduce((sum, d) => sum + d.count, 0) > LIMITS.maxDiceTotal) throw new Fail("too-many-dice");
    return { ok: true, value: { source, ast, dice } };
  } catch (error) {
    if (error instanceof Fail) return { ok: false, error: error.kind };
    throw error;
  }
}

export type EvalOutcome = { ok: true; total: number; terms: DiceTerm[] } | { ok: false; error: ExprError };

/**
 * Rolls every die in the expression (left to right, using `rollDie`) and works out the total.
 * Division keeps decimals along the way; the final total is rounded toward zero.
 */
export function evaluate(parsed: ParsedExpression, rollDie: (sides: number) => number): EvalOutcome {
  const terms: DiceTerm[] = parsed.dice.map((d) => (d.keep ? { count: d.count, sides: d.sides, rolls: [], keep: d.keep } : { count: d.count, sides: d.sides, rolls: [] }));
  const checked = (value: number): number => {
    if (!Number.isFinite(value) || Math.abs(value) > LIMITS.maxAbsValue) throw new Fail("too-large");
    return value;
  };

  const walk = (node: Node): number => {
    switch (node.t) {
      case "num":
        return node.v;
      case "dice": {
        const term = terms[node.index]!;
        for (let n = 0; n < term.count; n++) term.rolls.push(rollDie(term.sides));
        const kept = keptFlags(term);
        return term.rolls.reduce((sum, roll, index) => (kept[index] ? sum + roll : sum), 0);
      }
      case "neg":
        return -walk(node.a);
      case "bin": {
        const a = walk(node.a);
        const b = walk(node.b);
        if (node.op === "/" && b === 0) throw new Fail("div-zero");
        return checked(node.op === "+" ? a + b : node.op === "-" ? a - b : node.op === "*" ? a * b : a / b);
      }
    }
  };

  try {
    const total = Math.trunc(checked(walk(parsed.ast)));
    return { ok: true, total: total === 0 ? 0 : total, terms };
  } catch (error) {
    if (error instanceof Fail) return { ok: false, error: error.kind };
    throw error;
  }
}
