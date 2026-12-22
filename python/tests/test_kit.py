"""Checks for the take-home kit. Run from this folder's parent: python3 -m unittest discover -s tests"""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

import oracle  # noqa: E402
import run_game  # noqa: E402

FIXTURE = json.loads((ROOT / "fixtures" / "twist-recovery.json").read_text(encoding="utf-8"))
ALPHA = int(FIXTURE["alpha"])
SOLUTION = (ROOT / "solutions" / "twist_recovery.py").read_text(encoding="utf-8")
WITHOUT_LARGEST = SOLUTION.replace('for order in info["twist_factors"]:', 'for order in info["twist_factors"][:-1]:')
CHECKED = SOLUTION.replace("oracle.query(", "oracle.query_checked(")


def program_from(source):
    """Compile a variant of a program the way run_game.py does, from a temporary file."""
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as handle:
        handle.write(source)
    try:
        return run_game.load_program(handle.name)
    finally:
        Path(handle.name).unlink()


def namespace_of(path):
    namespace = {}
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), namespace)
    return namespace


def fixed_game():
    return oracle.Game("twist-recovery", alpha=ALPHA)


class FixtureTests(unittest.TestCase):
    def test_curve_values_match_the_independent_fixture(self):
        self.assertEqual(
            [str(oracle.P), oracle.A, str(oracle.Q), str(oracle.G), str(oracle.CURVE_ORDER), str(oracle.TWIST_ORDER)],
            [FIXTURE[k] for k in ("p", "A", "q", "g", "curve_order", "twist_order")],
        )
        self.assertEqual(list(oracle.TWIST_FACTORS), FIXTURE["twist_factors"])
        self.assertEqual(str(oracle.ladder(ALPHA, oracle.G)), FIXTURE["public"])

    def test_every_ladder_reproduces_the_rfc7748_vectors(self):
        p25519 = 2**255 - 19
        ladders = [namespace_of(ROOT / folder / "twist_recovery.py")["ladder"] for folder in ("starters", "solutions")]
        for vector in FIXTURE["rfc7748"]:
            k = bytearray.fromhex(vector["scalar"])
            k[0] &= 248
            k[31] = (k[31] & 127) | 64
            u = bytearray.fromhex(vector["u"])
            u[31] &= 127
            for ladder in ladders:
                out = ladder(int.from_bytes(k, "little"), int.from_bytes(u, "little"), p25519, 486662)
                self.assertEqual(out.to_bytes(32, "little").hex(), vector["output"])

    def test_services_and_small_logs_reproduce_the_fixture(self):
        open_service = oracle.Service(ALPHA, validate=False)
        checked = oracle.Service(ALPHA, validate=True)
        for point in FIXTURE["twist_points"]:
            u, order, r = int(point["u"]), point["order"], point["alpha_mod_order"]
            self.assertEqual(str(open_service.query(u)), point["answer"])
            with self.assertRaises(oracle.Refused):
                checked.query(u)
            self.assertEqual(oracle.small_log(u, int(point["answer"]), order), min(r, order - r))
        four = int(FIXTURE["twist_points"][0]["u"])
        self.assertIsNone(oracle.Service(int(FIXTURE["alpha_multiple_of_4"]), False).query(four))
        self.assertEqual(oracle.small_log(four, None, 4), 0)
        curve_four = FIXTURE["curve_point_order_4"]
        self.assertEqual(str(checked.query(int(curve_four["u"]))), curve_four["answer"])
        # Both game methods send the point at infinity as None.
        multiple_of_4 = oracle.Game("twist-recovery", alpha=int(FIXTURE["alpha_multiple_of_4"]))
        self.assertIsNone(multiple_of_4.query(FIXTURE["twist_points"][0]["u"]))
        self.assertIsNone(multiple_of_4.query_checked(curve_four["u"]))
        public = int(FIXTURE["public"])
        for s in FIXTURE["accepted_scalars"]:
            self.assertTrue(oracle.evaluate(int(s), public).won)


class GameTests(unittest.TestCase):
    def test_the_solution_wins_fresh_games_and_loses_without_the_largest_factor(self):
        solution, control = run_game.load_program(ROOT / "solutions" / "twist_recovery.py"), program_from(WITHOUT_LARGEST)
        self.assertNotEqual(WITHOUT_LARGEST, SOLUTION)
        for _ in range(3):
            self.assertTrue(run_game.play(solution(), "twist-recovery").won)
            lost = run_game.play(control(), "twist-recovery")
            self.assertEqual((lost.won, lost.title), (False, "Wrong scalar"))

    def test_validation_refuses_the_first_twist_point_and_ends_the_game(self):
        self.assertNotEqual(CHECKED, SOLUTION)
        with self.assertRaisesRegex(RuntimeError, r"query_checked refused u = 1\b.*not on the curve E"):
            run_game.play(program_from(CHECKED)(), "twist-recovery")
        game = fixed_game()
        self.assertEqual(game.query_checked(FIXTURE["curve_point_order_4"]["u"]), FIXTURE["curve_point_order_4"]["answer"])
        with self.assertRaises(RuntimeError):
            game.query_checked(FIXTURE["twist_points"][2]["u"])
        with self.assertRaisesRegex(RuntimeError, "ended"):
            game.info()

    def test_each_win_condition_matters_on_its_own(self):
        public = int(FIXTURE["public"])
        q = oracle.Q
        rows = (
            (ALPHA, (True, True, True)),
            (q - ALPHA, (True, True, True)),
            (ALPHA + q, (False, True, False)),
            (ALPHA + 1, (True, False, False)),
            (0, (False, False, False)),
            (q, (False, False, False)),
        )
        for s, expected in rows:
            self.assertEqual(tuple(oracle.evaluate(s, public)), expected, s)

    def test_titles_and_details_name_the_first_failure(self):
        def outcome(s):
            game = fixed_game()
            for point in FIXTURE["twist_points"]:
                game.query(point["u"])
            return game.finish(s.to_bytes(8, "big"))

        won = outcome(ALPHA)
        self.assertEqual(won.title, "Secret scalar recovered")
        self.assertIn("This is the secret scalar α itself. 5 of the 5 points", won.detail)
        self.assertIn("This is q − α. It has the same public key as α, because (q − α)·G is the negative of α·G and has "
                      "the same x-coordinate. The x-only service cannot tell them apart.", outcome(oracle.Q - ALPHA).detail)
        self.assertEqual(outcome(0).detail, "You returned 0. The secret scalar is a number from 1 to q − 1.")
        self.assertIn("not smaller than q", outcome(ALPHA + oracle.Q).detail)
        self.assertEqual(outcome(0).title, "Scalar out of range")
        wrong = outcome(1)
        self.assertEqual(wrong.title, "Wrong scalar")
        self.assertEqual(wrong.detail, f"For your scalar, x(s·G) is {FIXTURE['g']}, but the service’s public key is {FIXTURE['public']}.")

    def test_info_gives_public_values_only_and_every_game_is_new(self):
        facts = fixed_game().info()
        self.assertEqual(facts, {k: FIXTURE[k] for k in ("p", "A", "q", "g", "public", "curve_order", "twist_order", "twist_factors")})
        self.assertNotIn(FIXTURE["alpha"], json.dumps(facts))
        first, second = oracle.create_game("twist-recovery"), oracle.create_game("twist-recovery")
        self.assertNotEqual(first.info()["public"], second.info()["public"])
        draws = {oracle.random_scalar() for _ in range(64)}
        self.assertEqual(len(draws), 64)
        self.assertTrue(all(1 <= alpha < oracle.Q for alpha in draws))

    def test_wrong_answers_arguments_and_limits_stop_the_game(self):
        for wrong, says in (
            (bytes(7), "exactly 8 bytes, but it returned 7"),
            (bytes(9), "exactly 8 bytes, but it returned 9"),
            (7, "returned a number"),
            (7.0, "returned a number"),
            (FIXTURE["alpha"], "returned text"),
            (True, "one bytes value of 8 bytes"),
            ([1, 2], "one bytes value of 8 bytes"),
            (None, "without returning anything"),
        ):
            with self.assertRaisesRegex(Exception, says):
                fixed_game().finish(wrong)
        self.assertEqual(oracle.read_scalar(b"\xff" * 8), 2**64 - 1)

        misuse = (
            ("info", ("please",), "info\\(\\) with nothing between"),
            ("query", (9,), "decimal text with 1 to 19 digits"),
            ("query", ("-1",), "decimal text with 1 to 19 digits"),
            ("query", ("12345678901234567890",), "decimal text with 1 to 19 digits"),
            ("query", (str(oracle.P),), "not smaller than p"),
            ("query", ("1", "2"), "decimal text"),
            ("query_checked", ("2.5",), "decimal text"),
            ("small_log", ("1", None), "three values"),
            ("small_log", ("1", "1", 4.5), "order must be a whole number from 2 to 2000000"),
            ("small_log", ("1", "1", 1), "order must be a whole number"),
            ("small_log", ("1", "1", True), "order must be a whole number"),
            ("small_log", ("1", "1", oracle.LOG_ORDER_LIMIT + 1), "order must be a whole number"),
            ("small_log", ("1", "1", "4"), "order must be a whole number"),
            ("small_log", (FIXTURE["g"], FIXTURE["public"], 109), "does not have order exactly 109"),
            ("small_log", ("0", None, 4), "does not have order exactly 4"),
            ("small_log", ("1", None, 8), "does not have order exactly 8"),
            ("small_log", ("1", 5, 4), "decimal text"),
        )
        for name, arguments, says in misuse:
            game = fixed_game()
            with self.assertRaisesRegex(Exception, says):
                getattr(game, name)(*arguments)
            with self.assertRaisesRegex(RuntimeError, "ended"):
                game.info()
        # The page receives a list of three values however they were written.
        self.assertEqual(fixed_game().small_log(["1", "1", 4.0]), 1)
        self.assertIsNone(fixed_game().small_log(FIXTURE["twist_points"][1]["u"], FIXTURE["g"], 109))
        # A twist coordinate outside the subgroup of U has no logarithm either.
        self.assertIsNone(fixed_game().small_log(FIXTURE["twist_points"][1]["u"], FIXTURE["twist_points"][2]["u"], 109))

        busy = fixed_game()
        for call in range(oracle.QUERY_BUDGET):
            (busy.query if call % 2 else busy.query_checked)(FIXTURE["g"])
        with self.assertRaisesRegex(RuntimeError, r"allows 8 oracle calls, and your program made call number 9 \(oracle.query\)"):
            busy.query(FIXTURE["g"])

        chatty = fixed_game()
        for call in range(oracle.FREE_LIMIT):
            chatty.info() if call % 2 else chatty.small_log("1", "1", 4)
        with self.assertRaisesRegex(RuntimeError, "at most 16 calls"):
            chatty.info()

    def test_the_same_point_gets_the_same_answer(self):
        game = fixed_game()
        point = FIXTURE["twist_points"][4]
        self.assertEqual([game.query(point["u"]), game.query(point["u"])], [point["answer"]] * 2)

    def test_the_record_names_the_secret_and_the_refused_points(self):
        game = fixed_game()
        for point in FIXTURE["twist_points"][1:]:
            game.query(point["u"])
        game.query(FIXTURE["g"])
        game.query_checked(FIXTURE["curve_point_order_4"]["u"])
        result = game.finish((oracle.Q - ALPHA).to_bytes(8, "big"))
        self.assertTrue(result.won)
        self.assertEqual(result.record, {
            "exercise": "twist-recovery",
            "secret_scalar": FIXTURE["alpha"],
            "also_accepted": FIXTURE["accepted_scalars"][1],
            "public_key": FIXTURE["public"],
            "returned_scalar": FIXTURE["accepted_scalars"][1],
            "in_range": True,
            "matches_public_key": True,
            "points_sent_to_query": 5,
            "refused_by_validation": 4,
        })

    def test_the_program_sees_only_the_four_methods(self):
        oracle_view, _ = run_game.open_oracle(fixed_game())
        self.assertEqual(repr(oracle_view), "<oracle: info, query, query_checked, small_log>")


class ProgramTests(unittest.TestCase):
    def test_the_command_line_counts_wins(self):
        for folder, line in (("solutions", "twist-recovery: 2/2 wins"), ("starters", "twist-recovery: 0/1 wins")):
            trials = "2" if folder == "solutions" else "1"
            command = [sys.executable, "-B", str(ROOT / "run_game.py"), str(ROOT / folder / "twist_recovery.py"), "--trials", trials]
            done = subprocess.run(command, capture_output=True, text=True, check=True)
            self.assertIn(line, done.stdout)


if __name__ == "__main__":
    unittest.main()
