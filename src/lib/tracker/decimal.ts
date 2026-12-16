/**
 * Decimal-safe money primitive for the Solana revenue tracker.
 *
 * All financial values are held as a fixed-point integer (a "money" number
 * expressed in units of 10^-9) so that no floating point ever touches a
 * revenue or commission figure. The 9-decimal scale matches Solana's SOL
 * lamport precision and absorbs any SPL token with up to 9 decimals without
 * loss. Percentages are integers. Rounding is half-up on magnitude.
 *
 * This module is pure: no network, no Node APIs — it runs in the browser,
 * the server, and the tests.
 */

/** Fixed decimal scale: a Money value equals `atomic / 10^scale`. */
export const MONEY_SCALE = 1_000_000_000n;
export const MONEY_DECIMALS = 9;

export interface Money {
  /** The value in units of 10^-{@link MONEY_DECIMALS}. May be negative. */
  readonly atomic: bigint;
  readonly scale: number;
}

/** Build a Money from a value already expressed in 10^-9 units. */
export function fromScaled(atomic: bigint): Money {
  return { atomic, scale: MONEY_DECIMALS };
}

/**
 * Convert a token's raw integer amount into Money, given the token's decimal
 * count. Exact for decimals in [0, 9].
 */
export function tokenToMoney(rawUnits: bigint, tokenDecimals: number): Money {
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 9) {
    throw new RangeError(`unsupported token decimals: ${tokenDecimals}`);
  }
  const factor = 10n ** BigInt(9 - tokenDecimals);
  return { atomic: rawUnits * factor, scale: MONEY_DECIMALS };
}

/** Build a Money from a decimal string such as "1.5". Exact up to 9 places. */
export function parseMoney(text: string): Money {
  const trimmed = text.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) throw new Error(`invalid money literal: "${text}"`);
  const neg = trimmed.startsWith("-");
  const body = neg ? trimmed.slice(1) : trimmed;
  const [intPart, fracPart = ""] = body.split(".");
  const fracPadded = (fracPart + "0".repeat(9)).slice(0, 9);
  const atomic = BigInt(intPart || "0") * MONEY_SCALE + BigInt(fracPadded);
  return { atomic: neg ? -atomic : atomic, scale: MONEY_DECIMALS };
}

export function addMoney(a: Money, b: Money): Money {
  return { atomic: a.atomic + b.atomic, scale: MONEY_DECIMALS };
}

export function subMoney(a: Money, b: Money): Money {
  return { atomic: a.atomic - b.atomic, scale: MONEY_DECIMALS };
}

export function isZero(m: Money): boolean {
  return m.atomic === 0n;
}

/** The zero money value. */
export function zeroMoney(): Money {
  return { atomic: 0n, scale: MONEY_DECIMALS };
}

export function isNegative(m: Money): boolean {
  return m.atomic < 0n;
}

export function maxMoney(a: Money, b: Money): Money {
  return a.atomic >= b.atomic ? a : b;
}

/**
 * Multiply a money value by an integer percentage (0..100), rounding the
 * result half-up on its magnitude.
 */
export function mulPercent(m: Money, percent: bigint): Money {
  if (percent < 0n || percent > 100n) throw new RangeError(`percent out of range: ${percent}`);
  const neg = m.atomic < 0n;
  const magnitude = neg ? -m.atomic : m.atomic;
  const num = magnitude * percent;
  const quotient = num / 100n;
  const remainder = num % 100n;
  const rounded = remainder * 2n >= 100n ? quotient + 1n : quotient;
  return { atomic: neg ? -rounded : rounded, scale: MONEY_DECIMALS };
}

/** Format a Money as a trimmed decimal string (no trailing zeros). */
export function toFixed(m: Money): string {
  const neg = m.atomic < 0n;
  const magnitude = neg ? -m.atomic : m.atomic;
  const whole = magnitude / MONEY_SCALE;
  const frac = magnitude % MONEY_SCALE;
  const fracText = frac.toString().padStart(9, "0").replace(/0+$/, "");
  const number = fracText ? `${whole}.${fracText}` : whole.toString();
  return neg && magnitude > 0n ? `-${number}` : number;
}

/** Parse an integer percentage (0..100). Used for commission rates. */
export function parsePercent(text: string): bigint {
  const value = BigInt(Math.round(Number(text)));
  if (value < 0n || value > 100n) throw new RangeError(`percent out of range: ${text}`);
  return value;
}
