/**
 * Challenge game: recover the secret scalar of the x-only service from answers to chosen twist points.
 *
 * Every game draws a new secret scalar α and builds two copies of the lab's own XService with it:
 * one with input validation OFF (`oracle.query`) and one with validation ON (`oracle.query_checked`),
 * exactly as Exhibit 2 switches it. The student sees only the public values of the toy curve and the
 * public key x(α·G). The answer is judged with the lab's own x-only ladder, the same check that
 * Exhibit 2 uses for its recovered scalar. Nothing here re-implements the curve arithmetic.
 */

import {
  createBudgetedGame,
  type KitJudgement,
  type KitLogEntry,
  type StudentGame,
  type WireValue,
} from 'crypto-lab-hidden-bit/experiments';

import { P } from '../field/fp';
import { A, GENERATOR_X, ORDER, Q, TWIST, TWIST_FACTORS } from '../curve/fixtures';
import { toMain, toTwist } from '../curve/maps';
import { ladder, onCurve } from '../curve/montgomery';
import { multiply } from '../curve/weierstrass';
import { bsgs } from '../dlog/bsgs';
import { XService } from '../service/xonly';

/** Counted calls to oracle.query and oracle.query_checked together, in one game. */
export const QUERY_BUDGET = 8;
/** Free calls to oracle.info and oracle.small_log together, in one game. */
export const FREE_LIMIT = 16;
/** The answer: the scalar as 8 bytes, most significant byte first. */
export const SCALAR_BYTES = 8;
/** oracle.small_log uses the lab's baby-step giant-step code, which stops at this order. */
export const LOG_ORDER_LIMIT = 2_000_000;

/** One game's secret and the public key that the student receives. */
export interface TwistTarget {
  readonly alpha: bigint;
  readonly publicX: bigint;
}

export interface ScalarEvaluation {
  /** The scalar is from 1 to q − 1. */
  readonly inRange: boolean;
  /** The lab's x-only ladder gives x(s·G) equal to the service's public key. */
  readonly matchesKey: boolean;
  readonly won: boolean;
}

/** A secret scalar from 1 to q − 1, every value equally likely (rejection sampling on 64 random bits). */
export function randomScalar(): bigint {
  const range = Q - 1n;
  const limit = (1n << 64n) - ((1n << 64n) % range);
  for (;;) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
    const value = bytes.reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
    if (value < limit) return (value % range) + 1n;
  }
}

/** A new secret α and its x-only public key x(α·G), made by the lab's own service. */
export function newTarget(alpha: bigint = randomScalar()): TwistTarget {
  return { alpha, publicX: new XService(alpha).publicKey };
}

/** State each win condition separately. */
export function evaluateScalar(s: bigint, target: TwistTarget): ScalarEvaluation {
  const inRange = s >= 1n && s < Q;
  const matchesKey = ladder(s, GENERATOR_X) === target.publicX;
  return { inRange, matchesKey, won: inRange && matchesKey };
}

/** How many of the points sent to oracle.query the validating service refuses. */
export function refusedByValidation(log: readonly KitLogEntry[], target: TwistTarget): { sent: number; refused: number } {
  const validating = new XService(target.alpha, true);
  let sent = 0;
  let refused = 0;
  for (const entry of log) {
    if (entry.method !== 'query') continue;
    sent += 1;
    try {
      validating.query(BigInt(entry.input as string));
    } catch {
      refused += 1;
    }
  }
  return { sent, refused };
}

/** Say what happened in plain words, naming the first condition that failed. */
export function explainScalar(
  result: ScalarEvaluation,
  s: bigint,
  target: TwistTarget,
  validation: { sent: number; refused: number },
): { readonly title: string; readonly detail: string } {
  if (result.won) {
    const which = s === target.alpha
      ? 'This is the secret scalar α itself.'
      : 'This is q − α. It has the same public key as α, because (q − α)·G is the negative of α·G and has the same x-coordinate. The x-only service cannot tell them apart.';
    return {
      title: 'Secret scalar recovered',
      detail: `x(s·G) is the service’s public key ${target.publicX}. ${which} ${validation.refused} of the ${validation.sent} points that you sent to oracle.query are not on the curve E. With validation on, the service refuses such a point before it multiplies.`,
    };
  }
  if (!result.inRange) {
    return {
      title: 'Scalar out of range',
      detail: s === 0n
        ? 'You returned 0. The secret scalar is a number from 1 to q − 1.'
        : `You returned ${s}, which is not smaller than q = ${Q}. The secret scalar is a number from 1 to q − 1, so reduce your number mod q.`,
    };
  }
  const yours = ladder(s, GENERATOR_X);
  return {
    title: 'Wrong scalar',
    detail: `For your scalar, x(s·G) is ${yours ?? 'the point at infinity'}, but the service’s public key is ${target.publicX}.`,
  };
}

/** The answer: exactly 8 bytes, most significant byte first. */
export function readScalar(raw: unknown): bigint {
  if (raw instanceof Uint8Array) {
    if (raw.length !== SCALAR_BYTES) {
      throw new Error(`recover(oracle) must return exactly ${SCALAR_BYTES} bytes, but it returned ${raw.length}. Use s.to_bytes(8, "big").`);
    }
    return raw.reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
  }
  if (typeof raw === 'number') {
    throw new Error('recover(oracle) returned a number. Return the scalar as 8 bytes instead: s.to_bytes(8, "big").');
  }
  if (typeof raw === 'string') {
    throw new Error('recover(oracle) returned text. Return the scalar as 8 bytes instead: int(text).to_bytes(8, "big").');
  }
  throw new Error('recover(oracle) must return the scalar as one bytes value of 8 bytes: s.to_bytes(8, "big").');
}

/** A coordinate sent by the student: decimal text, smaller than p. */
export function readCoordinate(raw: unknown, where: string): bigint {
  if (typeof raw !== 'string' || !/^[0-9]{1,19}$/.test(raw)) {
    throw new Error(`${where} needs each coordinate as decimal text with 1 to 19 digits, for example str(u).`);
  }
  const value = BigInt(raw);
  if (value >= P) {
    throw new Error(`${where}: the coordinate ${raw} is not smaller than p = ${P}. Reduce it mod p first.`);
  }
  return value;
}

/** The prime numbers that divide n (n is at most two million here). */
function primeFactors(n: bigint): bigint[] {
  const primes: bigint[] = [];
  for (let d = 2n; d * d <= n; d += 1n) {
    if (n % d !== 0n) continue;
    primes.push(d);
    while (n % d === 0n) n /= d;
  }
  if (n > 1n) primes.push(n);
  return primes;
}

/**
 * The smallest k ≥ 0 with x(k·U) = x, for a point U of exactly the given small order, found with
 * the lab's own baby-step giant-step code. x(k·U) = x((order − k)·U), so the answer is at most
 * order / 2. Returns 0 when x is None (the point at infinity) and None when no k exists.
 */
export function smallLog(argument: unknown): WireValue {
  const where = 'oracle.small_log(u, x, order)';
  if (!Array.isArray(argument) || argument.length !== 3) {
    throw new Error(`Call ${where} with three values: u and x as decimal text (x may be None), and order as a whole number.`);
  }
  const [rawU, rawX, rawOrder] = argument as unknown[];
  const u = readCoordinate(rawU, where);
  const x = rawX === null ? null : readCoordinate(rawX, where);
  if (typeof rawOrder !== 'number' || !Number.isInteger(rawOrder) || rawOrder < 2 || rawOrder > LOG_ORDER_LIMIT) {
    throw new Error(`${where}: order must be a whole number from 2 to ${LOG_ORDER_LIMIT}.`);
  }
  const order = BigInt(rawOrder);
  // A u-coordinate names a point on E when x³ + A·x² + x is a square, and on the twist otherwise.
  const lift = onCurve(u) ? toMain : toTwist;
  const base = lift(u);
  const exact = base !== null && multiply(order, base) === null
    && primeFactors(order).every((prime) => multiply(order / prime, base) !== null);
  if (!exact) {
    throw new Error(`${where}: the point U with x-coordinate ${u} does not have order exactly ${order}. Send a point U for which ${order}·U is the point at infinity and no smaller multiple of U is.`);
  }
  if (x === null) return 0;
  const target = lift(x);
  if (target === null) return null;
  const k = bsgs(base, target, order);
  return k === null ? null : Number(k < order - k ? k : order - k);
}

function noArguments(argument: unknown): void {
  if (!Array.isArray(argument) || argument.length > 0) {
    throw new Error('Call oracle.info() with nothing between the parentheses.');
  }
}

export interface TwistRecoveryOptions {
  /** A fixed secret for tests. Real games always draw a new one. */
  readonly alpha?: bigint;
}

/** One fresh game for the browser Challenge. */
export function createTwistRecoveryChallenge(options: TwistRecoveryOptions = {}): StudentGame<bigint> {
  const target = newTarget(options.alpha ?? randomScalar());
  const open = new XService(target.alpha, false);
  const checked = new XService(target.alpha, true);
  const info: WireValue = {
    p: P.toString(),
    A: Number(A),
    q: Q.toString(),
    g: GENERATOR_X.toString(),
    public: target.publicX.toString(),
    curve_order: ORDER.toString(),
    twist_order: TWIST.toString(),
    twist_factors: TWIST_FACTORS.map(Number),
  };

  return createBudgetedGame<bigint>({
    budget: QUERY_BUDGET,
    publicLimit: FREE_LIMIT,
    methods: {
      info: {
        counted: false,
        run(argument: unknown): WireValue {
          noArguments(argument);
          return info;
        },
      },
      small_log: { counted: false, run: smallLog },
      query: {
        counted: true,
        run(argument: unknown): WireValue {
          const x = open.query(readCoordinate(argument, 'oracle.query(u)'));
          return x === null ? null : x.toString();
        },
      },
      query_checked: {
        counted: true,
        run(argument: unknown): WireValue {
          const u = readCoordinate(argument, 'oracle.query_checked(u)');
          let x: bigint | null;
          try {
            x = checked.query(u);
          } catch (error) {
            if (error instanceof RangeError && error.message.includes('REFUSED')) {
              throw new Error(`oracle.query_checked refused u = ${u}. For this u, x³ + 1206·x² + x is not a square mod p, so the point is not on the curve E. The validating service stops before it multiplies by α, and the game ends here.`);
            }
            throw error;
          }
          return x?.toString() ?? null;
        },
      },
    },
    parseResult: readScalar,
    judge(s: bigint, log: readonly KitLogEntry[]): KitJudgement {
      const result = evaluateScalar(s, target);
      const validation = refusedByValidation(log, target);
      return {
        won: result.won,
        ...explainScalar(result, s, target, validation),
        record: {
          exercise: 'twist-recovery',
          secret_scalar: target.alpha.toString(),
          also_accepted: (Q - target.alpha).toString(),
          public_key: target.publicX.toString(),
          returned_scalar: s.toString(),
          in_range: result.inRange,
          matches_public_key: result.matchesKey,
          points_sent_to_query: validation.sent,
          refused_by_validation: validation.refused,
        },
      };
    },
  });
}
