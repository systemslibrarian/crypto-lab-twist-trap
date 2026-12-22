import 'crypto-lab-hidden-bit/experiments/style.css';
import {
  mountStudentWorkspace,
  type StudentExercise,
  type StudentWorkspace,
} from 'crypto-lab-hidden-bit/experiments';

import twistSolution from '../python/solutions/twist_recovery.py?raw';
import twistStarter from '../python/starters/twist_recovery.py?raw';
import {
  FREE_LIMIT,
  LOG_ORDER_LIMIT,
  QUERY_BUDGET,
  SCALAR_BYTES,
  createTwistRecoveryChallenge,
} from './challenge/twist-recovery';

/** The shared panel can also run JavaScript. This lab offers Python only, so this is never shown. */
const UNUSED_JAVASCRIPT = 'async function attack() { return new Uint8Array(8); }';

const API_HINT = `def recover(oracle) -> bytes. oracle.info() returns a dictionary. "p", "q", "g", "public", "curve_order" and "twist_order" are numbers written as text, "A" is 1206, and "twist_factors" is the list [4, 109, 35851, 83357, 1769701]. oracle.query(u) and oracle.query_checked(u) take the x-coordinate u of a point U as text, such as str(u), and return x(α·U) as text, or None for the point at infinity. oracle.small_log(u, x, order) takes u and x as text (x may be None) and order as a whole number. For a point U of exactly that order (at most ${LOG_ORDER_LIMIT}), it returns the smallest k for which x(k·U) is x: 0 when x is None, and None when there is no such k.`;

const READING = [
  {
    href: 'https://doi.org/10.17487/RFC7748',
    label: 'RFC 7748: section 5 gives the same ladder, and appendix A chooses curves whose twist order is a small number times a large prime',
  },
];

export const twistRecovery: StudentExercise<bigint> = {
  id: 'twist-recovery',
  label: 'Recover α from twist points',
  description:
    'The service multiplies every point you send by its secret scalar α and returns the x-coordinate of the result. With validation off, it also multiplies points on the twist. The twist is a second curve: an x that is not on E is on the twist, and the same x-only formulas work there. The number of points on the twist is a product of small numbers.',
  inputHint: `Return the scalar as exactly ${SCALAR_BYTES} bytes, with the most significant byte first: s.to_bytes(8, "big"). Both α and q − α win.`,
  apiHint: API_HINT,
  metric: {
    kind: 'recovery',
    explanation:
      'Success is the share of fresh games you won. A game counts as won only when your scalar is from 1 to q − 1 and this lab’s x-only ladder gives the service’s public key for it. The result is about this toy curve of 61 bits, whose twist has only small factors in its order. It says nothing about X25519, whose twist order is 4 times a large prime.',
  },
  card: {
    construction:
      'The numbers are taken mod p = 2^61 − 1. The curve E is y² = x³ + 1206·x² + x. Its point G has prime order q, about 2^59. The service holds a secret scalar α and publishes x(α·G), the x-coordinate of α·G. It computes with x-coordinates only, using the Montgomery ladder of Exhibit 1. The ladder never needs y, so it gives an answer for every x, also for an x on the twist. An x is on the twist when x³ + 1206·x² + x is not a square mod p. The twist has 2p + 2 − 4q points, and that number is 4 · 109 · 35851 · 83357 · 1769701.',
    game:
      'Every game draws a new α. You receive p, A, q, the x-coordinate g of G, the public key and the twist order with its factors. Return α, or q − α, which has the same public key.',
    budget: `You may send ${QUERY_BUDGET} points in all to oracle.query and oracle.query_checked. The attack needs 5. oracle.info and oracle.small_log are free, up to ${FREE_LIMIT} calls together. Your program has 4 seconds for each game, and you get one answer per game.`,
    predict:
      'Before you run anything, decide how many points you must send, and how many candidates for α are left when you keep both signs of every answer.',
    notes: [
      'A number v is a square mod p when pow(v, (p - 1) // 2, p) is 0 or 1. When the result is p − 1, v is not a square.',
      'When your program wins, change oracle.query to oracle.query_checked and run it again. Compare the message with Exhibit 2 when validation is ON.',
    ],
    links: READING,
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter: twistStarter, apiHint: API_HINT },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: twistSolution,
    title: 'Ask in five small groups, then join the answers',
    prediction: 'Every fresh game is won: 100% success, with 5 points sent.',
    explanation:
      'For each factor of the twist order, the program finds a twist point U whose order is exactly that factor: it takes an x for which x³ + A·x² + x is not a square, which is a point on the twist, and multiplies that point by the twist order divided by the factor. The service multiplies U by α without a check. The answer stays in the small group of U, so small_log gives the remainder of α after division by the factor. Only the sign is unknown, because −k·U has the same x-coordinate as k·U: the remainder is k or the factor minus k. The program keeps both signs and joins them with the Chinese remainder theorem (CRT). The five factors multiply to more than q, so α is one of at most 32 candidates, and the public key shows which one. The fixed service checks that x³ + A·x² + x is a square before it multiplies. It refuses the first twist point, and the attack learns nothing.',
  },
  createGame: () => createTwistRecoveryChallenge(),
};

export function mountTwistTrapChallenge(panel: HTMLElement): StudentWorkspace {
  panel.classList.add('student-workspace');
  return mountStudentWorkspace(panel, {
    exercises: [twistRecovery],
    kind: 'Recover',
    level: 'Advanced',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Recover the service’s secret scalar by sending it points that are not on its curve.',
    intro:
      'In Exhibit 2 the page sends five twist points to the service and recovers its secret for you. Now you write that attack yourself in Python and measure how often it works. Each answer to a point that you choose on the twist gives two possible remainders of the secret after division by one small number. Your program joins these remainders. Then you send the same points to the service with validation on and see where it stops.',
    rules:
      'Every game draws a new secret scalar α from 1 to q − 1. You win when your scalar s is from 1 to q − 1 and x(s·G) is the service’s public key. Both α and q − α do this: (q − α)·G is the negative of α·G, and a point and its negative have the same x-coordinate. oracle.query does not check its input. oracle.query_checked is the same service with validation on: a point that is not on E ends the game. An exception, a wrong return type or a timeout stops the run as an error. It is never counted as a win.',
    runtimeHint:
      'Every game starts your program again from the beginning, with a new α. Your Python runs inside this page, in a separate worker. A program that needs more than 4 seconds for one game is stopped, and the next run starts clean.',
    traceHint:
      'This shows the points that your program sent and what came back. The secret α is never sent to your program. The exported results of the last game contain it, so you can compare it with your answer.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Write down how many points you think the attack needs, and why.',
        'Run the starter without changing it. It returns 1. Work out how likely that is to win.',
        'Write the attack. Print each factor of the twist order with the number that small_log returns.',
        'Leave out the factor 1769701 and run again. Explain why no candidate fits now.',
        'Change oracle.query to oracle.query_checked and run again. Name the check that stops the attack.',
      ],
      handIn: 'Hand in your program, the exported results and one sentence that answers the last step.',
    },
    defaultTrials: 10,
    maxTrials: 20,
    pythonKit: { href: 'twist-trap-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'twist-trap-challenge.json',
  });
}
