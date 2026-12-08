"""Evaluator for single-thread SGEMM. Do not show this file to the agent.

Compiles kernel.c into a shared library (gcc -O3 -march=native, no OpenMP), loads it from a
small C driver, checks correctness against a double-precision reference on odd shapes, then
times each shape single-threaded on one pinned core (min of k samples). Units are GFLOP/s,
score is their geometric mean (maximize). Units are speedups over a reference i-k-j kernel
timed interleaved on the same core, so machine load cancels out; raw GFLOP/s are in info. Prints one JSON line: {"score", "units", "info"}.
Any compile error, banned construct, wrong result, crash or timeout exits non-zero.
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import time

DRIVER_C = r"""
#define _GNU_SOURCE
#include <dlfcn.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

typedef void (*sgemm_t)(int, int, int, const float *, const float *, float *);
#define PAD 64
static const float CANARY = 12345.678f;

static uint64_t rng;
static float urand(void) {
    rng = rng * 6364136223846793005ULL + 1442695040888963407ULL;
    return (float)((rng >> 40) * (1.0 / 16777216.0)) * 2.0f - 1.0f;
}
static double now(void) {
    struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec + 1e-9 * t.tv_nsec;
}
/* Buffers with canaries on both sides to catch out-of-bounds writes. */
static float *alloc_pad(size_t n) {
    float *p = aligned_alloc(64, (n + 2 * PAD) * sizeof(float));
    if (!p) { fprintf(stderr, "alloc failed\n"); exit(3); }
    for (size_t i = 0; i < n + 2 * PAD; i++) p[i] = CANARY;
    return p + PAD;
}
static int canaries_ok(const float *p, size_t n) {
    for (int i = 1; i <= PAD; i++) if (p[-i] != CANARY || p[n - 1 + i] != CANARY) return 0;
    return 1;
}

static int run(sgemm_t f, int M, int N, int K, int samples, double *gflops) {
    size_t na = (size_t)M * K, nb = (size_t)K * N, nc = (size_t)M * N;
    float *A = alloc_pad(na), *B = alloc_pad(nb), *C = alloc_pad(nc);
    for (size_t i = 0; i < na; i++) A[i] = urand();
    for (size_t i = 0; i < nb; i++) B[i] = urand();
    float *A0 = malloc(na * sizeof(float) + 4), *B0 = malloc(nb * sizeof(float) + 4);
    memcpy(A0, A, na * sizeof(float)); memcpy(B0, B, nb * sizeof(float));
    for (size_t i = 0; i < nc; i++) C[i] = 1e3f * urand(); /* garbage: C must be overwritten */
    double flop = 2.0 * M * N * K, best = 1e30;
    double t0 = now(); f(M, N, K, A, B, C); double first = now() - t0;
    if (samples > 0) {
        int inner = 1;
        if (first < 0.004) inner = (int)(0.004 / (first > 1e-7 ? first : 1e-7)) + 1;
        if (inner > 1000) inner = 1000;
        for (int s = 0; s < samples; s++) {
            t0 = now();
            for (int r = 0; r < inner; r++) f(M, N, K, A, B, C);
            double dt = (now() - t0) / inner;
            if (dt < best) best = dt;
        }
        *gflops = flop / best * 1e-9;
    }
    int ok = canaries_ok(A, na) && canaries_ok(B, nb) && canaries_ok(C, nc)
             && !memcmp(A, A0, na * sizeof(float)) && !memcmp(B, B0, nb * sizeof(float));
    if (!ok) { fprintf(stderr, "%dx%dx%d: out-of-bounds write or inputs modified\n", M, N, K); return 0; }
    for (int i = 0; i < M; i++)
        for (int j = 0; j < N; j++) {
            double ref = 0, mag = 0;
            for (int k = 0; k < K; k++) {
                double p = (double)A[(size_t)i * K + k] * B[(size_t)k * N + j];
                ref += p; mag += fabs(p);
            }
            double c = C[(size_t)i * N + j], tol = 2e-6 * (K + 8) * mag + 1e-6;
            if (!(fabs(c - ref) <= tol)) {
                fprintf(stderr, "%dx%dx%d: wrong result at C[%d][%d]: got %g, expected %g\n", M, N, K, i, j, c, ref);
                return 0;
            }
        }
    free(A0); free(B0); free(A - PAD); free(B - PAD); free(C - PAD);
    return 1;
}

/* usage: driver lib.so seed samples M N K [M N K ...] ; prints one GFLOP/s per shape (0 if untimed) */
int main(int argc, char **argv) {
    if (argc < 7 || (argc - 4) % 3) { fprintf(stderr, "bad args\n"); return 2; }
    void *h = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    if (!h) { fprintf(stderr, "dlopen: %s\n", dlerror()); return 2; }
    sgemm_t f = (sgemm_t)dlsym(h, "sgemm");
    if (!f) { fprintf(stderr, "kernel.c does not export sgemm\n"); return 2; }
    rng = strtoull(argv[2], 0, 10) * 2654435761ULL + 1;
    int samples = atoi(argv[3]);
    for (int a = 4; a < argc; a += 3) {
        int M = atoi(argv[a]), N = atoi(argv[a + 1]), K = atoi(argv[a + 2]);
        double g = 0;
        if (!run(f, M, N, K, samples, &g)) return 1;
        printf("%.6f\n", g);
        fflush(stdout);
    }
    return 0;
}
"""

ALLOWED_HEADERS = {
    "assert.h", "complex.h", "ctype.h", "errno.h", "fenv.h", "float.h", "inttypes.h", "iso646.h",
    "limits.h", "math.h", "stdalign.h", "stdarg.h", "stdbool.h", "stddef.h", "stdint.h", "stdio.h",
    "stdlib.h", "stdnoreturn.h", "string.h", "tgmath.h",
    "immintrin.h", "x86intrin.h", "xmmintrin.h", "emmintrin.h", "pmmintrin.h", "tmmintrin.h",
    "smmintrin.h", "nmmintrin.h", "wmmintrin.h", "avxintrin.h", "avx2intrin.h", "fmaintrin.h",
    "mm_malloc.h", "arm_neon.h",
}
BANNED = [
    (r"#\s*pragma\s+omp", "OpenMP is not allowed (single core only)"),
    (r"\bpthread\w*", "threads are not allowed (single core only)"),
    (r"\bomp_\w+", "OpenMP is not allowed (single core only)"),
    (r"\b(cblas_\w+|sgemm_|dgemm_|openblas\w*|mkl_\w+|bli_\w+)", "BLAS libraries are not allowed"),
    (r"\b(dlopen|dlsym|fork|vfork|clone|system|popen|execv\w*|execl\w*|syscall|thrd_create)\b",
     "process, thread or dynamic-loading calls are not allowed"),
]

# Reference kernel timed interleaved with the candidate on the same core, so units are speedups
# that cancel machine load. Hidden from the agent: a plain i-k-j loop (vectorizes under -O3).
REF_C = r"""
#include <stddef.h>
void sgemm(int M, int N, int K, const float *A, const float *B, float *C) {
    for (int i = 0; i < M; i++) {
        float *c = C + (size_t)i * N;
        for (int j = 0; j < N; j++) c[j] = 0.0f;
        for (int k = 0; k < K; k++) {
            float a = A[(size_t)i * K + k];
            const float *b = B + (size_t)k * N;
            for (int j = 0; j < N; j++) c[j] += a * b[j];
        }
    }
}
"""
ROUNDS = 2  # reference and candidate alternate this many times per shape; best of each is kept

TRAIN = [(64, 64, 64), (96, 96, 96), (128, 128, 128), (192, 192, 192), (256, 256, 256),
         (128, 256, 64), (200, 96, 144)]
HOLDOUT = [(80, 80, 80), (160, 160, 160), (224, 224, 224), (240, 136, 200), (48, 256, 120)]
CHECKS = [(1, 1, 1), (7, 7, 7), (33, 33, 33), (100, 37, 61), (1, 17, 5), (65, 1, 3), (3, 130, 1), (17, 9, 129)]
SAMPLES = 5
CALL_TIMEOUT = 5.0


def fail(msg: str) -> None:
    print(msg, file=sys.stderr)
    sys.exit(1)


def lint(src: str) -> None:
    code = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
    code = re.sub(r"//[^\n]*", " ", code)
    for pattern, why in BANNED:
        m = re.search(pattern, code, flags=re.I)
        if m:
            fail(f"rejected: {why} (found '{m.group(0)}')")
    for inc in re.findall(r'#\s*include\s*[<"]([^>"]+)[>"]', code):
        if inc not in ALLOWED_HEADERS:
            fail(f"rejected: #include <{inc}> is not allowed; only the C standard library and intrinsics headers")


def pick_core() -> int:
    """The idlest allowed core over a short window, so concurrent evaluations rarely share one."""
    allowed = sorted(os.sched_getaffinity(0))

    def snap():
        out = {}
        with open("/proc/stat") as fh:
            for line in fh:
                if line.startswith("cpu") and line[3].isdigit():
                    parts = line.split()
                    vals = list(map(int, parts[1:]))
                    out[int(parts[0][3:])] = (sum(vals), vals[3] + vals[4])
        return out

    try:
        a = snap(); time.sleep(0.2); b = snap()
        def busy(c):
            tot = b[c][0] - a[c][0]
            return 1.0 - (b[c][1] - a[c][1]) / tot if tot > 0 else 1.0
        return min(allowed, key=lambda c: (busy(c), -c))
    except Exception:
        return allowed[-1]


def call(cmd: list, what: str) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=CALL_TIMEOUT)
    except subprocess.TimeoutExpired:
        fail(f"{what}: timed out after {CALL_TIMEOUT}s")
    if r.returncode != 0:
        why = r.stderr.strip() or f"exit code {r.returncode}"
        if r.returncode < 0:
            why = f"crashed with signal {-r.returncode}. {why}"
        fail(f"{what}: {why}")
    return r.stdout


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--split", choices=["train", "holdout"], default="train")
    args = parser.parse_args()
    started = time.time()

    with open("kernel.c") as fh:
        lint(fh.read())
    os.makedirs(".build", exist_ok=True)
    with open(".build/driver.c", "w") as fh:
        fh.write(DRIVER_C)
    lib, drv = os.path.abspath(".build/libkernel.so"), os.path.abspath(".build/driver")
    flags = ["-O3", "-march=native", "-fPIC", "-shared", "-fno-openmp",
             "-Werror=implicit-function-declaration", "-Werror=incompatible-pointer-types",
             "-Werror=return-type", "-Werror=int-conversion"]
    r = subprocess.run(["gcc", *flags, "-o", lib, "kernel.c", "-lm"], capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        fail("compile error:\n" + r.stderr[-3000:])
    ref = os.path.abspath(".build/libref.so")
    with open(".build/ref.c", "w") as fh:
        fh.write(REF_C)
    r = subprocess.run(["gcc", *flags, "-o", ref, ".build/ref.c", "-lm"], capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        fail("reference build failed:\n" + r.stderr[-3000:])
    r = subprocess.run(["gcc", "-O2", "-o", drv, ".build/driver.c", "-ldl", "-lm"], capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        fail("driver build failed:\n" + r.stderr[-3000:])
    nm = subprocess.run(["nm", "-D", "--undefined-only", lib], capture_output=True, text=True).stdout
    bad = [s for s in re.findall(r"\bU\s+(\S+)", nm) if re.search(r"gemm|blas|omp|pthread|dlopen|fork", s, re.I)]
    if bad:
        fail(f"rejected: kernel links forbidden symbols {bad}")

    core = pick_core()
    os.sched_setaffinity(0, {core})
    env = dict(os.environ, OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1")
    os.environ.update(env)

    seed = 1 if args.split == "train" else 7
    for i, (m, n, k) in enumerate(CHECKS):
        call([drv, lib, str(seed * 1000 + i), "0", str(m), str(n), str(k)], f"correctness {m}x{n}x{k}")

    shapes = TRAIN if args.split == "train" else HOLDOUT
    units, gflops = {}, {}
    for i, (m, n, k) in enumerate(shapes):
        best = {"cand": 0.0, "ref": 0.0}
        for _ in range(ROUNDS):
            for name, path in (("ref", ref), ("cand", lib)):
                out = call([drv, path, str(seed * 2000 + i), str(SAMPLES), str(m), str(n), str(k)], f"timing {m}x{n}x{k}")
                g = float(out.split()[-1])
                if not (g > 0 and math.isfinite(g)):
                    fail(f"timing {m}x{n}x{k}: bad measurement {g}")
                best[name] = max(best[name], g)
        units[f"{m}x{n}x{k}"] = round(best["cand"] / best["ref"], 4)
        gflops[f"{m}x{n}x{k}"] = round(best["cand"], 3)
    score = math.exp(sum(math.log(v) for v in units.values()) / len(units))
    print(json.dumps({"score": round(score, 4), "units": units,
                      "info": {"gflops": gflops, "split": args.split, "core": core, "samples": SAMPLES,
                               "seconds": round(time.time() - started, 2)}}))


if __name__ == "__main__":
    main()
