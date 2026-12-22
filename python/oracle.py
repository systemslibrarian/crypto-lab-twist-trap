"""The Twist Trap game: a service that multiplies any point you send by its secret scalar.

Every game draws a new secret scalar alpha from 1 to q - 1. Your program receives the public
values of the toy curve and the public key x(alpha*G). The service behind oracle.query does not
check its input, so it also multiplies points of the quadratic twist. oracle.query_checked is the
same service with validation on: it refuses every point that is not on the curve E.

This file is a separate Python version of the game on the page. It uses only the Python standard
library. Its curve arithmetic is written for this classroom game only.
"""

import secrets
from collections import namedtuple

EXERCISES = ("twist-recovery",)

P = 2**61 - 1                    # the field prime p
A = 1206                         # the curve E: y^2 = x^3 + A*x^2 + x
Q = 576460752063358913           # the prime order of G
G = 2070064602348809406          # the x-coordinate of G
CURVE_ORDER = 4 * Q
TWIST_ORDER = 2 * P + 2 - CURVE_ORDER
TWIST_FACTORS = (4, 109, 35851, 83357, 1769701)

QUERY_BUDGET = 8                 # oracle.query and oracle.query_checked together
FREE_LIMIT = 16                  # oracle.info and oracle.small_log together
SCALAR_BYTES = 8
LOG_ORDER_LIMIT = 2_000_000

Result = namedtuple("Result", "won title detail record")
Evaluation = namedtuple("Evaluation", "in_range matches_key won")


class Refused(Exception):
    """The validating service refused a point that is not on E."""


def ladder(k, u):
    """x(k*U) with the x-only Montgomery ladder of RFC 7748, section 5, or None for infinity."""
    if k == 0:
        return None
    a24 = (A - 2) * pow(4, -1, P) % P
    x2, z2, x3, z3 = 1, 0, u, 1
    swap = 0
    for t in reversed(range(k.bit_length())):
        bit = (k >> t) & 1
        swap ^= bit
        if swap:
            x2, x3, z2, z3 = x3, x2, z3, z2
        swap = bit
        a, b = (x2 + z2) % P, (x2 - z2) % P
        aa, bb = a * a % P, b * b % P
        e = (aa - bb) % P
        c, d = (x3 + z3) % P, (x3 - z3) % P
        da, cb = d * a % P, c * b % P
        x3 = (da + cb) ** 2 % P
        z3 = u * (da - cb) ** 2 % P
        x2 = aa * bb % P
        z2 = e * (aa + a24 * e) % P
    if swap:
        x2, z2 = x3, z3
    return None if z2 == 0 else x2 * pow(z2, -1, P) % P


def rhs(u):
    return (u**3 + A * u * u + u) % P


def is_square(value):
    value %= P
    return value == 0 or pow(value, (P - 1) // 2, P) == 1


def on_curve(u):
    """True when u is a canonical x-coordinate of a point on E (x^3 + A*x^2 + x is a square)."""
    return 0 <= u < P and is_square(rhs(u))


# Montgomery-form points with y, for small_log: B*y^2 = x^3 + A*x^2 + x with B = 1 on E and
# B = -1 on the twist (-1 is not a square, because p = 3 mod 4). None is the point at infinity.

def _lift(x, b):
    value = rhs(x) * b % P
    y = pow(value, (P + 1) // 4, P)
    return (x, y) if y * y % P == value else None


def _add(one, two, b):
    if one is None:
        return two
    if two is None:
        return one
    (x1, y1), (x2, y2) = one, two
    if x1 == x2:
        if (y1 + y2) % P == 0:
            return None
        slope = (3 * x1 * x1 + 2 * A * x1 + 1) * pow(2 * b * y1, -1, P) % P
    else:
        slope = (y2 - y1) * pow(x2 - x1, -1, P) % P
    x3 = (b * slope * slope - A - x1 - x2) % P
    return (x3, (slope * (x1 - x3) - y1) % P)


def _times(k, point, b):
    total = None
    while k:
        if k & 1:
            total = _add(total, point, b)
        point = _add(point, point, b)
        k >>= 1
    return total


def _prime_factors(n):
    primes, d = [], 2
    while d * d <= n:
        if n % d == 0:
            primes.append(d)
            while n % d == 0:
                n //= d
        d += 1
    return primes + ([n] if n > 1 else [])


def small_log(u, x, order):
    """The smallest k >= 0 with x(k*U) = x, by baby-step giant-step; 0 for None, None if no k."""
    b = 1 if on_curve(u) else -1
    base = _lift(u, b)
    exact = base is not None and _times(order, base, b) is None and all(
        _times(order // prime, base, b) is not None for prime in _prime_factors(order))
    if not exact:
        raise ValueError(
            f"oracle.small_log(u, x, order): the point U with x-coordinate {u} does not have order exactly "
            f"{order}. Send a point U for which {order}·U is the point at infinity and no smaller multiple of U is.")
    if x is None:
        return 0
    target = _lift(x, b)
    if target is None:
        return None
    steps = int(order**0.5) + 1
    table, point = {}, None
    for j in range(steps):
        table.setdefault(point, j)
        point = _add(point, base, b)
    back = _times(steps, base, b)
    back = None if back is None else (back[0], -back[1] % P)
    for i in range(steps + 1):
        if target in table:
            k = (i * steps + table[target]) % order
            return min(k, order - k)
        target = _add(target, back, b)
    return None


class Service:
    """The lab's x-only key holder. With validate=True it refuses points that are not on E."""

    def __init__(self, alpha, validate):
        if not 0 < alpha < Q:
            raise ValueError("Bad private scalar")
        self._alpha, self._validate = alpha, validate

    def public_key(self):
        return ladder(self._alpha, G)

    def query(self, u):
        if not 0 <= u < P:
            raise ValueError("Refused: non-canonical u")
        if self._validate and not on_curve(u):
            raise Refused("REFUSED: not on E")
        return ladder(self._alpha, u)


def random_scalar():
    """A secret scalar from 1 to q - 1, every value equally likely."""
    return secrets.randbelow(Q - 1) + 1


def evaluate(s, public):
    """Both win conditions, each on its own."""
    in_range = 1 <= s < Q
    matches_key = ladder(s, G) == public
    return Evaluation(in_range, matches_key, in_range and matches_key)


def explain(result, s, alpha, public, sent, refused):
    """Name the first condition that failed, in plain words."""
    if result.won:
        which = ("This is the secret scalar α itself." if s == alpha else
                 "This is q − α. It has the same public key as α, because (q − α)·G is the negative of α·G "
                 "and has the same x-coordinate. The x-only service cannot tell them apart.")
        return ("Secret scalar recovered",
                f"x(s·G) is the service’s public key {public}. {which} {refused} of the {sent} points that you "
                "sent to oracle.query are not on the curve E. With validation on, the service refuses such a "
                "point before it multiplies.")
    if not result.in_range:
        if s == 0:
            return "Scalar out of range", "You returned 0. The secret scalar is a number from 1 to q − 1."
        return ("Scalar out of range",
                f"You returned {s}, which is not smaller than q = {Q}. The secret scalar is a number from 1 to "
                "q − 1, so reduce your number mod q.")
    yours = ladder(s, G)
    return ("Wrong scalar",
            f"For your scalar, x(s·G) is {'the point at infinity' if yours is None else yours}, but the "
            f"service’s public key is {public}.")


def read_scalar(raw):
    """The answer: exactly 8 bytes, most significant byte first."""
    if isinstance(raw, bytes):
        if len(raw) != SCALAR_BYTES:
            raise ValueError(f'recover(oracle) must return exactly {SCALAR_BYTES} bytes, but it returned {len(raw)}. Use s.to_bytes(8, "big").')
        return int.from_bytes(raw, "big")
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        raise TypeError('recover(oracle) returned a number. Return the scalar as 8 bytes instead: s.to_bytes(8, "big").')
    if isinstance(raw, str):
        raise TypeError('recover(oracle) returned text. Return the scalar as 8 bytes instead: int(text).to_bytes(8, "big").')
    raise TypeError('recover(oracle) must return the scalar as one bytes value of 8 bytes: s.to_bytes(8, "big").')


def read_coordinate(raw, where):
    """A coordinate: decimal text with 1 to 19 digits, smaller than p."""
    if not isinstance(raw, str) or not 1 <= len(raw) <= 19 or not all(c in "0123456789" for c in raw):
        raise ValueError(f"{where} needs each coordinate as decimal text with 1 to 19 digits, for example str(u).")
    value = int(raw)
    if value >= P:
        raise ValueError(f"{where}: the coordinate {raw} is not smaller than p = {P}. Reduce it mod p first.")
    return value


def _argument(arguments):
    """As on the page: no value arrives as [], one value as itself, several values as a list."""
    return arguments[0] if len(arguments) == 1 else list(arguments)


class Game:
    """One fresh game. Your program receives this object as `oracle`."""

    def __init__(self, exercise, alpha=None):
        if exercise not in EXERCISES:
            raise ValueError(f"choose one of: {', '.join(EXERCISES)}")
        self._alpha = alpha if alpha is not None else random_scalar()
        self._open = Service(self._alpha, validate=False)
        self._checked = Service(self._alpha, validate=True)
        self._public = self._open.public_key()
        self._counted = 0
        self._free = 0
        self._sent = []
        self._ended = False

    def _call(self, name, counted, run):
        if self._ended:
            raise RuntimeError("This game has ended. Start a fresh game.")
        try:
            if counted:
                self._counted += 1
                if self._counted > QUERY_BUDGET:
                    raise RuntimeError(
                        f"Over budget: this game allows {QUERY_BUDGET} oracle calls, and your program made call "
                        f"number {self._counted} (oracle.{name}). The game ends as an error, never a win.")
            else:
                self._free += 1
                if self._free > FREE_LIMIT:
                    raise RuntimeError(f"This game allows at most {FREE_LIMIT} calls to its public helper oracles.")
            return run()
        except Exception:
            self._ended = True
            raise

    def info(self, *arguments):
        """The public values: p, A, q, g, public, curve_order, twist_order and twist_factors."""
        def run():
            argument = _argument(arguments)
            if not isinstance(argument, (list, tuple)) or len(argument) > 0:
                raise ValueError("Call oracle.info() with nothing between the parentheses.")
            return {
                "p": str(P), "A": A, "q": str(Q), "g": str(G), "public": str(self._public),
                "curve_order": str(CURVE_ORDER), "twist_order": str(TWIST_ORDER),
                "twist_factors": list(TWIST_FACTORS),
            }
        return self._call("info", False, run)

    def small_log(self, *arguments):
        """small_log(u, x, order): the smallest k >= 0 with x(k*U) = x. Free."""
        def run():
            where = "oracle.small_log(u, x, order)"
            argument = _argument(arguments)
            if not isinstance(argument, (list, tuple)) or len(argument) != 3:
                raise ValueError(f"Call {where} with three values: u and x as decimal text (x may be None), and order as a whole number.")
            raw_u, raw_x, raw_order = argument
            u = read_coordinate(raw_u, where)
            x = None if raw_x is None else read_coordinate(raw_x, where)
            whole = isinstance(raw_order, (int, float)) and not isinstance(raw_order, bool) and float(raw_order).is_integer()
            if not whole or not 2 <= raw_order <= LOG_ORDER_LIMIT:
                raise ValueError(f"{where}: order must be a whole number from 2 to {LOG_ORDER_LIMIT}.")
            return small_log(u, x, int(raw_order))
        return self._call("small_log", False, run)

    def query(self, *arguments):
        """query(u): x(alpha*U) as decimal text, or None for the point at infinity. No validation."""
        def run():
            u = read_coordinate(_argument(arguments), "oracle.query(u)")
            x = self._open.query(u)
            self._sent.append(u)
            return None if x is None else str(x)
        return self._call("query", True, run)

    def query_checked(self, *arguments):
        """query_checked(u): the same service with validation on. A point not on E ends the game."""
        def run():
            u = read_coordinate(_argument(arguments), "oracle.query_checked(u)")
            try:
                x = self._checked.query(u)
            except Refused:
                raise RuntimeError(
                    f"oracle.query_checked refused u = {u}. For this u, x³ + 1206·x² + x is not a square mod p, so "
                    "the point is not on the curve E. The validating service stops before it multiplies by α, "
                    "and the game ends here.") from None
            return None if x is None else str(x)
        return self._call("query_checked", True, run)

    def finish(self, answer):
        if self._ended:
            raise RuntimeError("This game has ended. Start a fresh game.")
        if answer is None:
            raise TypeError('recover(oracle) finished without returning anything. End it with return s.to_bytes(8, "big").')
        s = read_scalar(answer)
        self._ended = True
        result = evaluate(s, self._public)
        refused = sum(1 for u in self._sent if not on_curve(u))
        title, detail = explain(result, s, self._alpha, self._public, len(self._sent), refused)
        record = {
            "exercise": "twist-recovery",
            "secret_scalar": str(self._alpha),
            "also_accepted": str(Q - self._alpha),
            "public_key": str(self._public),
            "returned_scalar": str(s),
            "in_range": result.in_range,
            "matches_public_key": result.matches_key,
            "points_sent_to_query": len(self._sent),
            "refused_by_validation": refused,
        }
        return Result(result.won, title, detail, record)


def create_game(exercise):
    return Game(exercise)
