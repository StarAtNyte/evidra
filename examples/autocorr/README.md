# First autocorrelation inequality (upper bound on C1)

For nonnegative f supported on [-1/4, 1/4], C1 is the largest constant with
max_t (f*f)(t) >= C1 (∫f)^2 for every such f. Any explicit f gives an upper bound
max(f*f)/(∫f)^2 >= C1. Known: 1.2937 <= C1 (lower bound); the best upper bounds come from
step functions found by search.

`construct.py` returns the N step heights of f. The score is computed exactly for step
functions: 2N·max(h ⊛ h)/(Σh)². Lower is better. N may be up to 524288.

References for the upper bound: Matolcsi–Vinuesa 2010: 1.50992; AlphaEvolve 2025: 1.5053;
AlphaEvolve v2: 1.50317; ThetaEvolve: 1.50314; TTT-Discover 2026: 1.50286; community
submissions to Tao's optimizationproblems repository (late 2026): about 1.50266 with 262,144 steps.

Hints: the max of h⊛h is a minimax objective, so smooth it (log-sum-exp or p-norm with p
increasing), optimize in a parameterization that keeps h >= 0 (squares or exp), use FFT for
the convolution and its gradient, and refine at growing N (upsampling the carried solution).
