# Single-core SGEMM

`kernel.c` defines

```c
void sgemm(int M, int N, int K, const float *A, const float *B, float *C);
```

computing C = A·B for row-major single-precision matrices: A is M×K, B is K×N, C is M×N.
C must be fully overwritten (it is not zero on entry; do not accumulate into it). A and B
must not be modified, and nothing outside the three arrays may be written. The baseline is
the naive triple loop.

## Scoring

The file is compiled with `gcc -O3 -march=native -fPIC -shared` (x86-64 with AVX2 and FMA)
and called from a C harness on one pinned core. Each shape is a unit scored in GFLOP/s
(2·M·N·K / seconds, best of a few runs); the score is the geometric mean over shapes.
Higher is better. Shapes are square and rectangular, every dimension at most 256 and not
necessarily a multiple of 8 or of any block size. Results are checked against a
double-precision reference on random inputs, including tiny and odd shapes (M, N or K of 1,
7, 33, ...), with a float tolerance that scales with K. A wrong result, a crash, an
out-of-bounds write or a call that takes more than a few seconds makes the program invalid.

For scale: single-thread OpenBLAS reaches roughly 30+ GFLOP/s on these sizes; the naive
loop is about 1.

## Rules

- Single core only: no OpenMP (`#pragma omp`, `omp_*`), no pthreads or other threads or processes.
- No BLAS or other libraries. Only C standard library headers and intrinsics headers
  (`immintrin.h` and friends) may be included.
- Deterministic and self-contained; allocating scratch buffers (e.g. `aligned_alloc`) is fine.

## Ideas

- Loop order: i-k-j streams rows of B and C contiguously and vectorizes well.
- Cache blocking over M, N and K so the working set stays in L1/L2.
- Packing panels of A and B into contiguous, aligned buffers (BLIS/GotoBLAS style).
- Register tiling: an MR×NR micro-kernel (e.g. 6×16 floats with AVX2) that keeps C in
  registers and does broadcast-FMA over K.
- AVX2/FMA intrinsics (`_mm256_fmadd_ps`, `_mm256_broadcast_ss`), unrolling, prefetching.
- Clean edge handling for remainders (masked loads/stores or padded packing).
- Special-casing small shapes, where packing overhead dominates.


## Scoring

Each shape is scored as your kernel's speed divided by a fixed reference kernel's speed, both timed alternately on the same core. The score is the geometric mean over shapes, so machine load cancels out. A plain i-k-j loop is 1.0; the naive baseline is about 0.13; single-thread OpenBLAS is about 2.6.
