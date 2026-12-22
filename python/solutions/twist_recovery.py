def ladder(k, u, p, A):
    """Return the x-coordinate of k·U, or None for the point at infinity (RFC 7748, section 5)."""
    if k == 0:
        return None
    a24 = (A - 2) * pow(4, -1, p) % p
    x2, z2, x3, z3 = 1, 0, u, 1
    swap = 0
    for t in reversed(range(k.bit_length())):
        bit = (k >> t) & 1
        swap ^= bit
        if swap:
            x2, x3, z2, z3 = x3, x2, z3, z2
        swap = bit
        a, b = (x2 + z2) % p, (x2 - z2) % p
        aa, bb = a * a % p, b * b % p
        e = (aa - bb) % p
        c, d = (x3 + z3) % p, (x3 - z3) % p
        da, cb = d * a % p, c * b % p
        x3 = (da + cb) ** 2 % p
        z3 = u * (da - cb) ** 2 % p
        x2 = aa * bb % p
        z2 = e * (aa + a24 * e) % p
    if swap:
        x2, z2 = x3, z3
    if z2 == 0:
        return None
    return x2 * pow(z2, -1, p) % p


def crt(c, m, r, n):
    """The number from 0 to m·n - 1 that leaves c after division by m and r after division by n."""
    return c + m * ((r - c) * pow(m, -1, n) % n)


def twist_point(order, twist, p, A):
    """The x-coordinate of a point of exactly this order on the twist."""
    for x in range(2, p):
        # On the twist, x³ + A·x² + x is not a square: Euler's test gives p - 1.
        if pow((x**3 + A * x * x + x) % p, (p - 1) // 2, p) != p - 1:
            continue
        # Multiplying by twist // order removes every other factor of the twist order.
        u = ladder(twist // order, x, p, A)
        if u is None or (order == 4 and ladder(2, u, p, A) is None):
            continue  # no point of exactly this order: try the next x
        return u


def recover(oracle) -> bytes:
    info = oracle.info()
    p, A, q = int(info["p"]), info["A"], int(info["q"])
    g, public = int(info["g"]), int(info["public"])
    twist = int(info["twist_order"])

    candidates, modulus = [0], 1
    for order in info["twist_factors"]:
        u = twist_point(order, twist, p, A)
        # The service does not check u, so it multiplies a twist point by α.
        # The answer stays in the small group of U, so it shows α mod order.
        answer = oracle.query(str(u))
        k = oracle.small_log(str(u), answer, order)
        # x-only values cannot tell k·U from -k·U: α mod order is k or order - k.
        # Keep both, and join each with every candidate so far (CRT).
        candidates = [crt(c, modulus, r, order) for c in candidates for r in {k, -k % order}]
        modulus *= order

    # The five orders multiply to more than q, so α itself is one of the candidates.
    # The public key x(α·G) tells which one.
    for c in candidates:
        if 0 < c < q and ladder(c, g, p, A) == public:
            return c.to_bytes(8, "big")
    return (1).to_bytes(8, "big")  # no candidate fits: this answer loses
