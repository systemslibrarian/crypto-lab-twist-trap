import { readFileSync } from 'node:fs';
import type { StudentGame } from 'crypto-lab-hidden-bit/experiments';
import { describe, expect, it } from 'vitest';

import { P } from '../field/fp';
import { GENERATOR_X, ORDER, Q, TWIST, TWIST_FACTORS } from '../curve/fixtures';
import { ladder, onCurve, rhs } from '../curve/montgomery';
import { XService } from '../service/xonly';
import {
  FREE_LIMIT,
  LOG_ORDER_LIMIT,
  QUERY_BUDGET,
  SCALAR_BYTES,
  createTwistRecoveryChallenge,
  evaluateScalar,
  explainScalar,
  newTarget,
  randomScalar,
  smallLog,
} from './twist-recovery';

/** Values from an independent sympy and short-Weierstrass script, and the RFC 7748 vectors. */
const fixture = JSON.parse(
  readFileSync(new URL('../../python/fixtures/twist-recovery.json', import.meta.url), 'utf8'),
) as {
  p: string; A: number; q: string; g: string; curve_order: string; twist_order: string; twist_factors: number[];
  alpha: string; public: string; accepted_scalars: string[]; alpha_multiple_of_4: string;
  twist_points: { order: number; u: string; answer: string | null; alpha_mod_order: number }[];
  curve_point_order_4: { u: string; answer: string };
  rfc7748: { scalar: string; u: string; output: string }[];
};
const ALPHA = BigInt(fixture.alpha);

type Info = {
  p: string; A: number; q: string; g: string; public: string;
  curve_order: string; twist_order: string; twist_factors: number[];
};
const info = async (game: StudentGame<bigint>): Promise<Info> => await game.oracles.info([]) as unknown as Info;
const bytes8 = (s: bigint): Uint8Array =>
  Uint8Array.from({ length: 8 }, (_, i) => Number((s >> BigInt(8 * (7 - i))) & 0xffn));

/** The number from 0 to m·n − 1 that is c mod m and r mod n, for coprime m and n. */
function crt(c: bigint, m: bigint, r: bigint, n: bigint): bigint {
  let [a, b, x, y] = [m % n, n, 1n, 0n];
  while (b !== 0n) { const t = a / b; [a, b, x, y] = [b, a - t * b, y, x - t * y]; }
  return c + m * ((((r - c) * x) % n + n) % n);
}

/** A twist point of exact order `order`: x³ + A·x² + x is not a square, then multiply by twist / order. */
function twistPointOfOrder(order: bigint): bigint {
  for (let x = 2n; ; x += 1n) {
    if (onCurve(x) || rhs(x) === 0n) continue;
    const u = ladder(TWIST / order, x);
    if (u === null || ladder(order, u) !== null) continue;
    if (order === 4n && ladder(2n, u) === null) continue;
    return u;
  }
}

/** The worked attack, in TypeScript: query each twist point, take small logs, CRT over both signs. */
async function twistAttack(
  game: StudentGame<bigint>,
  method: 'query' | 'query_checked' = 'query',
  factors: readonly number[] = TWIST_FACTORS.map(Number),
): Promise<bigint> {
  const given = await info(game);
  let candidates = [0n];
  let modulus = 1n;
  for (const factor of factors) {
    const order = BigInt(factor);
    const u = twistPointOfOrder(order);
    const answer = await game.oracles[method](u.toString());
    const k = BigInt(await game.oracles.small_log([u.toString(), answer, factor]) as number);
    const signs = [...new Set([k, (order - k) % order])];
    candidates = candidates.flatMap((c) => signs.map((r) => crt(c, modulus, r, order)));
    modulus *= order;
  }
  const found = candidates.find((c) => c > 0n && c < Q && ladder(c, GENERATOR_X) === BigInt(given.public));
  return found ?? 1n;
}

describe('Twist Trap Challenge', () => {
  it('pins the budget, the free calls, the answer size and what info() discloses', async () => {
    expect([QUERY_BUDGET, FREE_LIMIT, SCALAR_BYTES, LOG_ORDER_LIMIT]).toEqual([8, 16, 8, 2_000_000]);
    const given = await info(createTwistRecoveryChallenge({ alpha: ALPHA }));
    expect(given).toEqual({
      p: fixture.p,
      A: fixture.A,
      q: fixture.q,
      g: fixture.g,
      public: fixture.public,
      curve_order: fixture.curve_order,
      twist_order: fixture.twist_order,
      twist_factors: fixture.twist_factors,
    });
    expect(JSON.stringify(given)).not.toContain(fixture.alpha);
  });

  it('reproduces the independent fixture and the RFC 7748 vectors with the lab’s own functions', async () => {
    expect([P, Q, GENERATOR_X, ORDER, TWIST].map(String))
      .toEqual([fixture.p, fixture.q, fixture.g, fixture.curve_order, fixture.twist_order]);
    // RFC 7748 section 5.2: the lab's ladder with p = 2^255 − 19 and A = 486662.
    const little = (hex: string): bigint => BigInt(`0x${hex.match(/../g)!.reverse().join('')}`);
    for (const vector of fixture.rfc7748) {
      const k = Uint8Array.from(vector.scalar.match(/../g)!, (h) => Number.parseInt(h, 16));
      k[0] &= 248; k[31] &= 127; k[31] |= 64;
      const u = Uint8Array.from(vector.u.match(/../g)!, (h) => Number.parseInt(h, 16));
      u[31] &= 127;
      const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      const out = ladder(little(toHex(k)), little(toHex(u)), (1n << 255n) - 19n, 486662n)!;
      expect(out.toString(16).padStart(64, '0').match(/../g)!.reverse().join('')).toBe(vector.output);
    }
    const open = new XService(ALPHA, false);
    const checked = new XService(ALPHA, true);
    expect(open.publicKey.toString()).toBe(fixture.public);
    for (const point of fixture.twist_points) {
      const u = BigInt(point.u);
      expect(open.query(u)?.toString() ?? null).toBe(point.answer);
      expect(() => checked.query(u)).toThrow(/REFUSED/);
      const r = point.alpha_mod_order;
      expect(smallLog([point.u, point.answer, point.order])).toBe(Math.min(r, point.order - r));
    }
    expect(new XService(BigInt(fixture.alpha_multiple_of_4), false).query(BigInt(fixture.twist_points[0].u))).toBeNull();
    expect(smallLog([fixture.twist_points[0].u, null, 4])).toBe(0);
    const multipleOf4 = createTwistRecoveryChallenge({ alpha: BigInt(fixture.alpha_multiple_of_4) });
    await expect(multipleOf4.oracles.query(fixture.twist_points[0].u)).resolves.toBeNull();
    await expect(multipleOf4.oracles.query_checked(fixture.curve_point_order_4.u)).resolves.toBeNull();
    expect(checked.query(BigInt(fixture.curve_point_order_4.u))?.toString()).toBe(fixture.curve_point_order_4.answer);
    // α ≡ 3 (mod 4), so the on-curve point of order 4 gives k = 1, the smaller of 3 and 4 − 3.
    expect(smallLog([fixture.curve_point_order_4.u, fixture.curve_point_order_4.answer, 4])).toBe(1);
    for (const s of fixture.accepted_scalars) expect(evaluateScalar(BigInt(s), newTarget(ALPHA)).won).toBe(true);
  });

  it('is won by the twist attack in fresh games and lost without the largest factor', async () => {
    for (let trial = 0; trial < 2; trial += 1) {
      const game = createTwistRecoveryChallenge();
      const outcome = await game.finish(game.parseResult(bytes8(await twistAttack(game))));
      expect(outcome).toMatchObject({ won: true, title: 'Secret scalar recovered' });
      expect(outcome.detail).toContain('5 of the 5 points that you sent to oracle.query are not on the curve E');

      // Without 1,769,701 the CRT modulus is about 1.3·10^12, far below q: no candidate fits.
      const control = createTwistRecoveryChallenge();
      const guess = await twistAttack(control, 'query', TWIST_FACTORS.slice(0, -1).map(Number));
      const lost = await control.finish(control.parseResult(bytes8(guess)));
      expect(lost).toMatchObject({ won: false, title: 'Wrong scalar' });
    }
  });

  it('refuses the first twist point when validation is on and ends the game', async () => {
    const game = createTwistRecoveryChallenge({ alpha: ALPHA });
    await expect(twistAttack(game, 'query_checked')).rejects.toThrow(/query_checked refused u = 1\b.*not on the curve E/);
    await expect(game.oracles.info([])).rejects.toThrow(/ended/);

    const curve = createTwistRecoveryChallenge({ alpha: ALPHA });
    expect(await curve.oracles.query_checked(fixture.curve_point_order_4.u)).toBe(fixture.curve_point_order_4.answer);
    expect(await curve.oracles.query_checked(fixture.g)).toBe(fixture.public);
  });

  it('draws a new secret for every game', async () => {
    const [first, second] = [createTwistRecoveryChallenge(), createTwistRecoveryChallenge()];
    expect((await info(first)).public).not.toBe((await info(second)).public);
    const draws = Array.from({ length: 64 }, randomScalar);
    expect(new Set(draws.map(String)).size).toBe(64);
    for (const alpha of draws) expect(alpha >= 1n && alpha < Q).toBe(true);
  });

  it('needs a scalar from 1 to q − 1 and the matching public key, each on its own', () => {
    const target = newTarget(ALPHA);
    const conditions = (s: bigint): unknown => {
      const { inRange, matchesKey, won } = evaluateScalar(s, target);
      return { inRange, matchesKey, won };
    };
    const all = { inRange: true, matchesKey: true, won: true };
    expect(conditions(ALPHA)).toEqual(all);
    expect(conditions(Q - ALPHA)).toEqual(all);
    expect(conditions(ALPHA + Q)).toEqual({ ...all, inRange: false, won: false });
    expect(conditions(ALPHA + 1n)).toEqual({ ...all, matchesKey: false, won: false });
    expect(conditions(0n)).toEqual({ inRange: false, matchesKey: false, won: false });
    expect(conditions(Q)).toEqual({ inRange: false, matchesKey: false, won: false });
  });

  it('names the first thing that went wrong in plain words', () => {
    const target = newTarget(ALPHA);
    const explain = (s: bigint, sent = 5, refused = 5): string => {
      const { title, detail } = explainScalar(evaluateScalar(s, target), s, target, { sent, refused });
      return `${title}: ${detail}`;
    };
    expect(explain(ALPHA)).toBe(`Secret scalar recovered: x(s·G) is the service’s public key ${fixture.public}. This is the secret scalar α itself. 5 of the 5 points that you sent to oracle.query are not on the curve E. With validation on, the service refuses such a point before it multiplies.`);
    expect(explain(Q - ALPHA, 6, 5)).toContain('This is q − α. It has the same public key as α, because (q − α)·G is the negative of α·G and has the same x-coordinate. The x-only service cannot tell them apart.');
    expect(explain(Q - ALPHA, 6, 5)).toContain('5 of the 6 points');
    expect(explain(0n)).toBe('Scalar out of range: You returned 0. The secret scalar is a number from 1 to q − 1.');
    expect(explain(ALPHA + Q)).toBe(`Scalar out of range: You returned ${ALPHA + Q}, which is not smaller than q = ${Q}. The secret scalar is a number from 1 to q − 1, so reduce your number mod q.`);
    expect(explain(1n)).toBe(`Wrong scalar: For your scalar, x(s·G) is ${GENERATOR_X}, but the service’s public key is ${fixture.public}.`);
  });

  it('stops the game on a wrong return type, wrong arguments and too many calls', async () => {
    const game = createTwistRecoveryChallenge({ alpha: ALPHA });
    expect(game.parseResult(bytes8(ALPHA))).toBe(ALPHA);
    expect(game.parseResult(new Uint8Array(8).fill(255))).toBe((1n << 64n) - 1n);
    expect(game.parseResult(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8))).toBe(0x0102030405060708n);
    expect(() => game.parseResult(new Uint8Array(7))).toThrow(/exactly 8 bytes, but it returned 7/);
    expect(() => game.parseResult(new Uint8Array(9))).toThrow(/exactly 8 bytes, but it returned 9/);
    expect(() => game.parseResult(7)).toThrow(/returned a number/);
    expect(() => game.parseResult(fixture.alpha)).toThrow(/returned text/);
    for (const wrong of [null, true, [1, 2], { s: 1 }]) expect(() => game.parseResult(wrong)).toThrow(/one bytes value of 8 bytes/);

    const misuse: [string, unknown, RegExp][] = [
      ['info', 'please', /info\(\) with nothing between/],
      ['query', 9, /decimal text with 1 to 19 digits/],
      ['query', '-1', /decimal text with 1 to 19 digits/],
      ['query', '12345678901234567890', /decimal text with 1 to 19 digits/],
      ['query', P.toString(), /not smaller than p/],
      ['query_checked', '2.5', /decimal text/],
      ['small_log', ['1', null], /three values/],
      ['small_log', ['1', '1', 4.5], /order must be a whole number from 2 to 2000000/],
      ['small_log', ['1', '1', 1], /order must be a whole number/],
      ['small_log', ['1', '1', LOG_ORDER_LIMIT + 1], /order must be a whole number/],
      ['small_log', ['1', '1', '4'], /order must be a whole number/],
      ['small_log', [fixture.g, fixture.public, 109], /does not have order exactly 109/],
      ['small_log', ['0', null, 4], /does not have order exactly 4/],
      ['small_log', ['1', null, 8], /does not have order exactly 8/],
      ['small_log', ['1', 5, 4], /decimal text/],
    ];
    for (const [method, argument, says] of misuse) {
      const fresh = createTwistRecoveryChallenge({ alpha: ALPHA });
      await expect(fresh.oracles[method](argument)).rejects.toThrow(says);
      await expect(fresh.oracles.info([])).rejects.toThrow(/ended/);
    }
    // A coordinate that is not on the same curve as U has no logarithm.
    expect(smallLog([fixture.twist_points[1].u, fixture.g, 109])).toBeNull();
    // A twist coordinate outside the subgroup of U has no logarithm either.
    expect(smallLog([fixture.twist_points[1].u, fixture.twist_points[2].u, 109])).toBeNull();

    const busy = createTwistRecoveryChallenge({ alpha: ALPHA });
    for (let call = 0; call < QUERY_BUDGET; call += 1) {
      await busy.oracles[call % 2 ? 'query' : 'query_checked'](fixture.g);
    }
    await expect(busy.oracles.query(fixture.g)).rejects.toThrow(/allows 8 oracle calls/);

    const chatty = createTwistRecoveryChallenge({ alpha: ALPHA });
    for (let call = 0; call < FREE_LIMIT; call += 1) {
      await (call % 2 ? chatty.oracles.info([]) : chatty.oracles.small_log(['1', '1', 4]));
    }
    await expect(chatty.oracles.info([])).rejects.toThrow(/at most 16 calls/);
  });

  it('answers the same point the same way within one game', async () => {
    const game = createTwistRecoveryChallenge({ alpha: ALPHA });
    const point = fixture.twist_points[4];
    expect(await game.oracles.query(point.u)).toBe(point.answer);
    expect(await game.oracles.query(point.u)).toBe(point.answer);
  });

  it('records the secret, the answer and how many points validation refuses', async () => {
    const game = createTwistRecoveryChallenge({ alpha: ALPHA });
    for (const point of fixture.twist_points.slice(1)) await game.oracles.query(point.u);
    await game.oracles.query(fixture.g);
    await game.oracles.query_checked(fixture.curve_point_order_4.u);
    const outcome = await game.finish(game.parseResult(bytes8(Q - ALPHA)));
    expect(outcome.won).toBe(true);
    expect(outcome.record).toEqual({
      exercise: 'twist-recovery',
      secret_scalar: fixture.alpha,
      also_accepted: fixture.accepted_scalars[1],
      public_key: fixture.public,
      returned_scalar: fixture.accepted_scalars[1],
      in_range: true,
      matches_public_key: true,
      points_sent_to_query: 5,
      refused_by_validation: 4,
    });
  });
});
