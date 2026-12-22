def ladder(k, u, p, A):
    """Return the x-coordinate of k·U, where U is the point with x-coordinate u.

    Returns None for the point at infinity. These are the formulas of RFC 7748,
    section 5, and the service uses the same ones. They use A but never B, so they
    work in the same way for points on the curve E and for points on its twist.
    """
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


def recover(oracle) -> bytes:
    info = oracle.info()
    print(info)
    p, A, q = int(info["p"]), info["A"], int(info["q"])
    g, public = int(info["g"]), int(info["public"])

    # The service multiplies every point you send by the secret scalar α.
    # Coordinates travel as decimal text: send str(u) and read the answer with int().
    answer = oracle.query(str(g))
    print("x(α·G) =", answer, "  public key =", public)
    print("ladder(7, g) =", ladder(7, g, p, A))

    # TODO: find α (or q - α) and return it.
    # oracle.query(str(u)) returns x(α·U) as text, or None for the point at infinity.
    # oracle.small_log(str(u), answer, order) returns the smallest k with
    # ladder(k, u, p, A) == int(answer), for a point U of exactly that small order.
    s = 1
    return s.to_bytes(8, "big")  # exactly 8 bytes, most significant byte first
