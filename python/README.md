# Twist Trap Python kit

This kit plays the same game as the
[Challenge on the page](https://systemslibrarian.github.io/crypto-lab-twist-trap/#challenge),
on your own computer. You need Python 3.10 or newer. There is nothing to install.

## Start here

1. Open `starters/twist_recovery.py` and read it. It already has the x-only ladder `ladder(k, u, p, A)`.
2. Run it. It prints what the service tells you and returns 1, so it wins no games yet.

   ```sh
   python3 run_game.py starters/twist_recovery.py
   ```

3. Change `recover(oracle)` until it wins.

On Windows, type `py` instead of `python3`.

## The curve and the service

- All numbers are taken mod p = 2^61 − 1. The curve E is y² = x³ + 1206·x² + x.
- G is a point on E with prime order q = 576460752063358913, about 2^59. Its x-coordinate is g.
- The service holds a secret scalar α from 1 to q − 1 and publishes its public key x(α·G).
- The service works with x-coordinates only, with the Montgomery ladder of RFC 7748, section 5.
  The ladder never needs y, so it also gives an answer for an x on the twist.
- An x is on the twist when x³ + 1206·x² + x is not a square mod p. A number v is a square mod p
  when `pow(v, (p - 1) // 2, p)` is 0 or 1. When the result is p − 1, v is not a square.
- The twist has 2p + 2 − 4q points. That number is 4 · 109 · 35851 · 83357 · 1769701.

## What your program receives

`recover(oracle)` receives an `oracle` with four methods. Coordinates always travel as decimal
text, because they are larger than 2^53: send `str(u)`, and read an answer with `int(answer)`.
Below, U is the point with x-coordinate u.

| Method | Counts against the 8 points? | What it returns |
| --- | --- | --- |
| `oracle.info()` | no (free) | a dictionary: `"p"`, `"q"`, `"g"`, `"public"`, `"curve_order"` and `"twist_order"` as text, `"A"` = 1206, `"twist_factors"` = `[4, 109, 35851, 83357, 1769701]` |
| `oracle.query(u)` | yes | x(α·U) as text, or `None` for the point at infinity. This service does **not** check u. |
| `oracle.query_checked(u)` | yes | the same service with validation on. A point that is not on E ends the game as an error. |
| `oracle.small_log(u, x, order)` | no (free) | the smallest k for which x(k·U) is x, for a point U of exactly this order (at most 2,000,000); 0 when x is `None`; `None` when there is no such k |

Limits in every game: 8 calls to `query` and `query_checked` together, 16 calls to `info` and
`small_log` together, and 4 seconds for your program. Breaking a rule (a wrong argument, a call too
many, a refused point) ends the game as an error, even when your program catches the error.

## How to win

Every game draws a new α. Return a scalar s as exactly 8 bytes, most significant byte first:
`s.to_bytes(8, "big")`. You win when

1. s is from 1 to q − 1, and
2. x(s·G) is the service's public key.

Both α and q − α win, because (q − α)·G is the negative of α·G and has the same x-coordinate.
The page accepts both in the same way.

`run_game.py` prints what happened in each game, then your success rate with a 95% interval.
Add `--trials 20` to play more games.

As on the page, your program runs in its own Python process and gets only the methods of the oracle.
The secret values stay in the other process. Your program may use 4 seconds for each game. An error, a
broken rule or more time than that ends the whole run, and the stopped game is not a win and not a loss.

When your program wins, change `oracle.query` to `oracle.query_checked` and run it again.
The first game stops with an error: the service with validation on refuses your first twist point.

## What is in the kit

- `starters/`: the program for you to finish.
- `solutions/`: one worked answer. Try it yourself first.
- `oracle.py`: the service, the rules of the game and a separate Python version of the curve
  arithmetic, written for this classroom game only.
- `run_game.py`: plays the games and counts the wins.
- `labkit/separate_process.py`: runs your program in its own process.
- `labkit/`: small helper functions. You do not need to read them.
- `tests/` and `fixtures/`: checks for the kit itself. Run them with
  `python3 -m unittest discover -s tests`.

The curve here is a toy of 61 bits whose twist order has only small factors. Real x-only curves
such as Curve25519 are chosen so that the twist order is a small number times a large prime
(RFC 7748, appendix A).
