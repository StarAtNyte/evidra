# Circle packing: 26 circles in a unit square

Place 26 non-overlapping circles inside the unit square [0,1]×[0,1] to maximize the sum of
their radii. `circles.py` defines `pack()`, which returns an (26, 3) numpy array of (x, y, r).

The checker allows 1e-9 tolerance for boundary and overlap. `pack()` may run an optimization,
for example a penalty or SLSQP formulation, a multistart search, or a careful hand-designed
pattern, but it must be deterministic (seed any randomness) and finish within about 60 seconds on
one CPU core. numpy and scipy are available.

Known results: AlphaEvolve (2025) 2.63586; ShinkaEvolve and ThetaEvolve (2025) about 2.635983, which is the best known.

## State carry-over

`solution.json` carries the parent program's packing. When your `pack()` runs, the parent's
file is present in the working directory. Start from it, improve it, and write the result
back. The checker validates whatever `pack()` returns, so only valid packings count. Compute
accumulates across generations, so a program that makes steady small improvements to the
incumbent beats one that restarts from scratch.
