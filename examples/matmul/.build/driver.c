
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
