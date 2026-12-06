# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/li3117516-afk/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/li3117516-afk/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A deterministic Rubik's Cube solver in TypeScript (Node 22, no dependencies),
built for the make.fun rubiks-cube-solver-01 bounty.

Two-phase Kociemba search: phase 1 reduces the cube to the
<U, D, R2, F2, L2, B2> subgroup, phase 2 searches within the subgroup.
Fixed node budget, two-pass retry, pure JS — no clock reads, no randomness,
so the same scramble always gives the same solution.

## Practice results

- 10/10 scrambles solved, solution lengths 18–20 moves
- Practice score 672,148 vs house baseline 585,405
- 17–23 seconds wall clock per run (limit 60 s)
