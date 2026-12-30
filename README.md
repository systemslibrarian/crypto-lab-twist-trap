# Twist Trap

## What It Is

Implements a 61-bit toy Montgomery ladder and affine short-Weierstrass arithmetic. Two static chosen-point services demonstrate five-query quadratic-twist and invalid-curve secret recovery; both input-validation toggles default ON. A separate verifier checks a recovered scalar against Bob’s public key. A Python Challenge lets students write the twist attack themselves and measure how often it recovers the secret scalar, with validation off and on. Not production crypto — a teaching demo. All material is generated in memory; this static site has no account, backend or key storage.

## Exhibits

1. Test a chosen x coordinate for curve or twist membership and run the same x-only ladder.
2. Switch off twist validation, query five exact-order twist points, solve small logs and CRT sign choices, and independently match Bob’s public x.
3. Switch off full-coordinate validation, send five points from alternate b′ curves and recover the full scalar.
4. Send an on-curve order-four point that passes the curve check, then remove the leak by clamping to a multiple of four.
5. Compute twist orders from published real-curve p and n values, and run RFC 7748 X25519 vectors through the lab’s own ladder.
6. Challenge: write the twist attack in Python, recover the service’s secret scalar from five chosen points, and see the validating service stop the same program.

## When to Use It

Use this to study the exact mechanism and its failure boundary. Do not use the toy implementation, keys or protocols in a deployed security system.

## Live Demo

[Open Twist Trap](https://systemslibrarian.github.io/crypto-lab-twist-trap/) to drive the exhibits. The build uses Vite's `/crypto-lab-twist-trap/` base for GitHub Pages.

## Challenge: Recover the Secret Scalar from Twist Points

The [Challenge panel](https://systemslibrarian.github.io/crypto-lab-twist-trap/#challenge) lets
students write and run Python in the page. It has one exercise, at advanced level.

| What the program receives | What it must return |
| --- | --- |
| p, A, q, the x-coordinate g of G, the public key x(α·G), the twist order and its factors 4 · 109 · 35851 · 83357 · 1769701 | the secret scalar as 8 bytes, most significant byte first |

The program has four oracle methods. `query(u)` is the x-only service with validation off: it
returns x(α·U) for any canonical u, also for a point on the twist. `query_checked(u)` is the same
service with validation on: a point that is not on E ends the game as an error. Together they allow
8 points per game. `info()` and `small_log(u, x, order)` are free, up to 16 calls together;
`small_log` runs the lab's baby-step giant-step code on a point of exactly the given order (at most
2,000,000) and returns the smallest k with x(k·U) = x, or `None` when there is no such k.

Every game draws a new α from 1 to q − 1. A game is won only when both of these are true:

1. The returned scalar s is from 1 to q − 1.
2. The lab's x-only ladder gives x(s·G) equal to the service's public key.

Both α and q − α pass, because (q − α)·G is the negative of α·G and has the same x-coordinate;
Exhibit 2 accepts them in the same way. The worked solution sends five twist points, takes the five small logs, keeps
both signs of each and joins them with the Chinese remainder theorem. It wins every game. The
starter returns 1 and wins about 3.5 games in 10^18. Without the factor 1769701 the CRT modulus is
about 1.3 · 10^12, far below q. That control finds α only when α itself is smaller than this
modulus, so it wins about 2.3 games in a million. The same worked
program sent to `query_checked` is refused at its first point. An exception, a wrong return type
or a timeout stops the run as an error and is never counted as a win. The result is about this
61-bit toy curve, not about X25519, whose twist order is 4 times a large prime.

The services are the lab's own `XService` in `src/service/xonly.ts`. The rules of the game are in
`src/challenge/twist-recovery.ts`. Python runs in the browser with Pyodide, which is served from
this site and is loaded only after the first run.

**Python kit.** The panel links to `twist-trap-python-kit.zip`, which plays the same game on
your own computer. It needs Python 3.10 or newer and nothing else. Its source is in
[`python/`](python/), with its own [README](python/README.md).

## What Can Go Wrong

An on-curve check does not remove a small subgroup on the curve; an all-zero output check does not prevent larger-order twist leakage on this toy fixture. Skipping full point validation permits scalar multiplication on other b′ curves regardless of the intended curve’s twist security.

## Real-World Usage

No real curve is attacked. The P-256, secp256k1 and Curve25519 table computes public group orders and divisibility; SafeCurves rho estimates are attributed estimates. Real attacks require a chosen-point service with a reused secret scalar.

## How to Run Locally

```sh
npm ci
npm run dev
```

## Build & Verify

```sh
npm test                          # unit tests and the Python kit tests
npm run build                     # type check and production build
npx playwright install chromium
npm run test:a11y                 # browser, accessibility and Challenge tests on that build
npm run test:mutations            # the lab's own source patches
npm run test:challenge-mutations  # proves that the Challenge tests notice a broken rule
```

19 unit tests. 9 prove toy group/factor facts, exact-order points, both end-to-end recovery paths (also when α is a multiple of a small order and the answer is O), cofactor behavior, both RFC 7748 scalar vectors and the 1,000-iteration vector. 10 check the rules of the Challenge, including the two RFC 7748 section 5.2 vectors run through the lab's ladder. 20 more tests check the Python kit, which has its own separate Python version of the service and of the small logarithm. `python/fixtures/twist-recovery.json` holds the values that the page and the kit must both reproduce; they were computed with sympy and a separate short-Weierstrass script, not with this lab's code.

The replayable mutation harness contains 5 concrete source patches. Each run first passes its named baseline test, requires a non-empty diff, a successful build and changed JavaScript bundle hash, then requires the owning test to fail and restores the original hash. A second harness applies 53 deliberate mistakes to the rules of the Challenge, one at a time; each changes the production build and makes a named test fail. The measured hashes are in `mutation-evidence-challenge.json`.

The Playwright suite (18 browser tests) scans reachable desktop and mobile states for WCAG 2.1 A/AA issues, independently rederives displayed claims, and runs real Python in the Challenge panel. GitHub Actions runs unit tests, production build and browser gate before deploying; it also gates Dependabot pull requests, groups minor/patch npm updates and dispatches a deploy after an automated merge.

## Performance

All runs are local to the browser. Work figures shown in the page are either actual counted operations or explicitly labelled mathematical estimates/extrapolations. Workers keep long searches cancellable where used. No speed number is a claim about a production deployment.

## Sources

- [Boneh–Shoup v0.6 §15.3.2](https://toc.cryptobook.us/)
- [RFC 7748](https://www.rfc-editor.org/rfc/rfc7748)
- [SEC 2 v2.0](https://www.secg.org/sec2-v2.pdf)
- [SafeCurves twist security](https://safecurves.cr.yp.to/twist.html)

## Further reading

<!-- BEGIN GENERATED FURTHER READING -->

The research papers and specifications behind this lab: where each construction comes from, the attacks and analyses that test it, and the standards it follows. Each note says what that source adds to this lab.

- **Original Curve25519 paper.** Daniel J. Bernstein. Curve25519: New Diffie-Hellman Speed Records. Public Key Cryptography – PKC 2006, pp. 207–228, 2006. [doi:10.1007/11745853_14](https://doi.org/10.1007/11745853_14). The paper that introduced Curve25519 and its Diffie–Hellman function, the curve whose twist order Exhibit 5 computes from published values; read it with RFC 7748 below, which fixes the X25519 function that Exhibit 5 runs through this lab's ladder.
- **X25519 specification.** Adam Langley, Mike Hamburg, Sean Turner. Elliptic Curves for Security. RFC 7748, RFC Editor, 2016. [doi:10.17487/RFC7748](https://doi.org/10.17487/RFC7748). Specifies the two curves and the X25519 function whose x-only Montgomery ladder Exhibits 1 and 5 follow; Exhibit 5 and the unit tests run its section 5.2 test vectors through this lab's own ladder.
- **Small-subgroup key recovery.** Chae Hoon Lim, Pil Joong Lee. A Key Recovery Attack on Discrete Log-based Schemes Using a Prime Order Subgroup. Advances in Cryptology – CRYPTO 1997, LNCS 1294, pp. 249–263, 1997. [doi:10.1007/bfb0052240](https://doi.org/10.1007/bfb0052240). A key-recovery attack on discrete-log schemes that work in a prime-order subgroup, the setting of this lab's service; Exhibit 4 shows an on-curve point outside the order-q subgroup that still leaks the secret modulo 4.
- **Differential fault attacks on elliptic curves.** Ingrid Biehl, Bernd Meyer, Volker Müller. Differential Fault Attacks on Elliptic Curve Cryptosystems. Advances in Cryptology – CRYPTO 2000, pp. 131–146, 2000. [doi:10.1007/3-540-44598-6_8](https://doi.org/10.1007/3-540-44598-6_8). Fault attacks on elliptic-curve cryptosystems, the fault-injection route that Exhibit 3 names as the original way onto other curves; the exhibit replaces the fault with a service that skips its full point check.
- **Validating elliptic-curve public keys.** Adrian Antipa, Daniel R. L. Brown, Alfred Menezes, René Struik, Scott A. Vanstone. Validation of Elliptic Curve Public Keys. Public Key Cryptography – PKC 2003, pp. 211–223, 2003. [doi:10.1007/3-540-36288-6_16](https://doi.org/10.1007/3-540-36288-6_16). On validating elliptic-curve public keys, the check that the ON setting of Exhibits 2 and 3 makes before every scalar multiplication; switching it OFF is what lets the five chosen points through.
- **Twist attack on the x-only Montgomery ladder.** Pierre-Alain Fouque, Reynald Lercier, Denis Réal, Frédéric Valette. Fault Attack on Elliptic Curve Montgomery Ladder Implementation. Workshop on Fault Diagnosis and Tolerance in Cryptography (FDTC 2008), IEEE, pp. 92–98, 2008. [doi:10.1109/FDTC.2008.15](https://doi.org/10.1109/FDTC.2008.15). Shows that a Montgomery ladder that does not use the y-coordinate can be made to compute on the curve's twist, and recovers the full secret with one or two faults; Exhibit 2 and the Challenge run the same twist idea with chosen points instead of faults.
- **Invalid-curve attacks on TLS libraries.** Tibor Jager, Jörg Schwenk, Juraj Somorovsky. Practical Invalid Curve Attacks on TLS-ECDH. Computer Security – ESORICS 2015, pp. 407–425, 2015. [doi:10.1007/978-3-319-24174-6_21](https://doi.org/10.1007/978-3-319-24174-6_21). Finds the point-membership check missing in widely used libraries, among them the ECC code of Oracle's Java and of Bouncy Castle, and describes an attack that extracts the long-term private key of a TLS server built on such a library: the deployed form of Exhibit 3 with validation OFF.
- **Curve domain parameters.** Lily Chen, Dustin Moody, Andrew Regenscheid, Angela Robinson, Karen Randall. Recommendations for Discrete Logarithm-based Cryptography: Elliptic Curve Domain Parameters. NIST SP 800-186, 2023. [doi:10.6028/nist.sp.800-186](https://doi.org/10.6028/nist.sp.800-186). The published curve-domain-parameter reference for comparison with the teaching models.

<!-- END GENERATED FURTHER READING -->

The page and these two lists share `src/reading.json` and `src/related.json`. Run `npm run reading:write` after editing either; the build runs `npm run reading:check`. [The verification record](docs/doi-verification.json) records bibliographic metadata and editions. Existing cryptographic code and dated research claims are unchanged.

## Related demos

<!-- BEGIN GENERATED RELATED DEMOS -->

- [Point Arithmetic](https://systemslibrarian.github.io/crypto-lab-ec-point-arithmetic/)
- [Log Forge](https://systemslibrarian.github.io/crypto-lab-log-forge/)
- [Curve Lens](https://systemslibrarian.github.io/crypto-lab-curve-lens/)
- [Key Exchange](https://systemslibrarian.github.io/crypto-lab-key-exchange/)
- [Weak Curves](https://systemslibrarian.github.io/crypto-lab-weak-curves/)

<!-- END GENERATED RELATED DEMOS -->

---

*One of the browser demos in the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*
