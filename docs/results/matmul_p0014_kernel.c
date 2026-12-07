/* Single-precision matrix multiply, row-major: C = A * B.
 * A is M x K, B is K x N, C is M x N. C must be fully overwritten (do not accumulate).
 *
 * Design: mixed register-block shapes for edges (LIBXSMM-style). Full work uses
 * the 6x16 tile. Ragged M is covered by a greedy decomposition into 6, 4, 2, 1-row
 * tiles, so no FMA is spent on rows that do not exist. Ragged N uses one of two
 * packed panel widths: a 16-wide panel (two YMM vectors) for remainders 9..15, and
 * an 8-wide panel (one YMM vector, 6x8 tile) for remainders 1..8, so narrow tails
 * do not pay for 16 lanes. Every tile shape is an always_inline instance of one
 * kernel specialised on (rows, vectors) at compile time, so absent accumulators
 * and row streams are dead code.
 * A is NOT packed: each tile reads its row streams of row-major A directly.
 * B is packed per KC block into full 16-wide panels plus at most one tail panel.
 * Loop order: KC block -> B panel -> row tiles, so one B panel is reused against
 * every row group before moving on. The direct (unpacked) path for small
 * problems is unchanged from the parent.
 * KC blocks K; the first block overwrites C, later blocks accumulate. */

#include <stdlib.h>
#include <string.h>
#include <immintrin.h>

#define MR 6     /* C rows per full tile */
#define NR 16    /* C columns per full panel (two YMM vectors of B) */
#define NR8 8    /* narrow tail panel width (one YMM vector) */
#define KC 256
#define MAXN 256 /* static B buffer covers N up to this; larger N uses malloc */

static float Bbuf[KC * MAXN] __attribute__((aligned(64)));

/* Lane mask source: mtab[8 - n .. 15 - n] has exactly n leading -1 lanes. */
static const int mtab[16] = {-1, -1, -1, -1, -1, -1, -1, -1,
                             0, 0, 0, 0, 0, 0, 0, 0};

/* Packs the kc x N block of B (leading dim ldb) for the packed path.
 * Full 16-wide panels q = 0..nFull-1 sit at Bp + q * kc * NR, element (k, c) at
 * k * NR + c. If N mod 16 = rem > 0, one tail panel follows at Bp + nFull * kc * NR
 * with stride tw = 8 (rem <= 8) or 16 (rem 9..15); its columns beyond rem are zero. */
static void pack_B(int kc, int N, const float *B, int ldb, float *Bp) {
    int nFull = N / NR;
    int rem = N - nFull * NR;
    for (int q = 0; q < nFull; q++) {
        const float *src0 = B + q * NR;
        float *dst = Bp + (size_t)q * kc * NR;
        for (int k = 0; k < kc; k++) {
            const float *src = src0 + (size_t)k * ldb;
            float *d = dst + k * NR;
            _mm256_store_ps(d, _mm256_loadu_ps(src));
            _mm256_store_ps(d + 8, _mm256_loadu_ps(src + 8));
        }
    }
    if (rem) {
        int tw = rem <= NR8 ? NR8 : NR;
        const float *src0 = B + (size_t)nFull * NR;
        float *dst = Bp + (size_t)nFull * kc * NR;
        for (int k = 0; k < kc; k++) {
            const float *src = src0 + (size_t)k * ldb;
            float *d = dst + k * tw;
            memcpy(d, src, sizeof(float) * (size_t)rem);
            for (int c = rem; c < tw; c++) d[c] = 0.0f;
        }
    }
}

/* Writes one row of a tile (nr valid columns) into C. v1 is used only when nr > 8. */
static inline void store_row(float *cr, __m256 v0, __m256 v1, int nr,
                             int accumulate) {
    if (nr == NR) {
        if (accumulate) {
            v0 = _mm256_add_ps(v0, _mm256_loadu_ps(cr));
            v1 = _mm256_add_ps(v1, _mm256_loadu_ps(cr + 8));
        }
        _mm256_storeu_ps(cr, v0);
        _mm256_storeu_ps(cr + 8, v1);
    } else if (nr > 8) {
        __m256i m1 = _mm256_loadu_si256((const __m256i *)(mtab + 16 - nr));
        if (accumulate) {
            v0 = _mm256_add_ps(v0, _mm256_loadu_ps(cr));
            v1 = _mm256_add_ps(v1, _mm256_maskload_ps(cr + 8, m1));
        }
        _mm256_storeu_ps(cr, v0);
        _mm256_maskstore_ps(cr + 8, m1, v1);
    } else {
        __m256i m0 = _mm256_loadu_si256((const __m256i *)(mtab + 8 - nr));
        if (accumulate) v0 = _mm256_add_ps(v0, _mm256_maskload_ps(cr, m0));
        _mm256_maskstore_ps(cr, m0, v0);
    }
}

/* Register-block kernel, specialised at compile time on MRc (rows, 1..6) and NV
 * (YMM vectors per row of B, 1 or 2). a points at row 0 of the tile in row-major
 * A (stride lda). b is a kc x (8*NV) packed panel, 32/64-byte aligned.
 * nr is the number of valid columns (nr > 8 iff NV == 2). */
static inline __attribute__((always_inline)) void kern(
    int MRc, int NV, int kc, const float *a, int lda, const float *b, float *c,
    int ldc, int nr, int accumulate) {
    const int bs = NV * 8;
    const float *ap[MR];
    for (int r = 0; r < MR; r++) ap[r] = a + (size_t)(r < MRc ? r : 0) * lda;

    __m256 acc[MR][2];
    for (int r = 0; r < MR; r++) {
        acc[r][0] = _mm256_setzero_ps();
        acc[r][1] = _mm256_setzero_ps();
    }

#pragma GCC unroll 4
    for (int k = 0; k < kc; k++) {
        __m256 b0 = _mm256_load_ps(b + (size_t)k * bs);
        __m256 b1 = b0;
        if (NV == 2) b1 = _mm256_load_ps(b + (size_t)k * bs + 8);
#pragma GCC unroll 6
        for (int r = 0; r < MRc; r++) {
            __m256 av = _mm256_broadcast_ss(ap[r] + k);
            acc[r][0] = _mm256_fmadd_ps(av, b0, acc[r][0]);
            if (NV == 2) acc[r][1] = _mm256_fmadd_ps(av, b1, acc[r][1]);
        }
    }

#pragma GCC unroll 6
    for (int r = 0; r < MRc; r++)
        store_row(c + (size_t)r * ldc, acc[r][0], acc[r][1], nr, accumulate);
}

/* Dispatch one tile of MRc rows (1, 2, 4 or 6) and NV vectors (1 or 2). */
static void tile(int MRc, int NV, int kc, const float *a, int lda,
                 const float *b, float *c, int ldc, int nr, int accumulate) {
    if (NV == 2) {
        switch (MRc) {
        case 6: kern(6, 2, kc, a, lda, b, c, ldc, nr, accumulate); return;
        case 4: kern(4, 2, kc, a, lda, b, c, ldc, nr, accumulate); return;
        case 2: kern(2, 2, kc, a, lda, b, c, ldc, nr, accumulate); return;
        default: kern(1, 2, kc, a, lda, b, c, ldc, nr, accumulate); return;
        }
    }
    switch (MRc) {
    case 6: kern(6, 1, kc, a, lda, b, c, ldc, nr, accumulate); return;
    case 4: kern(4, 1, kc, a, lda, b, c, ldc, nr, accumulate); return;
    case 2: kern(2, 1, kc, a, lda, b, c, ldc, nr, accumulate); return;
    default: kern(1, 1, kc, a, lda, b, c, ldc, nr, accumulate); return;
    }
}

/* Largest row tile (6, 4, 2 or 1) that fits in the rows still to cover. */
static inline int mrc_for(int rem) {
    return rem >= 6 ? 6 : rem >= 4 ? 4 : rem >= 2 ? 2 : 1;
}

/* Unpacked tile: B is read in place from row-major B (stride ldb); the N-edge
 * uses masked loads so no lane outside B is touched. Used for small problems
 * where a packing copy cannot be amortised. Full K, overwrites C. */
static inline __attribute__((always_inline)) void micro_direct_impl(
    int K, const float *a, int lda, const float *b, int ldb, float *c, int ldc,
    int mr, int nr, int full) {
    const float *a0 = a;
    const float *a1 = mr > 1 ? a + (size_t)1 * lda : a;
    const float *a2 = mr > 2 ? a + (size_t)2 * lda : a;
    const float *a3 = mr > 3 ? a + (size_t)3 * lda : a;
    const float *a4 = mr > 4 ? a + (size_t)4 * lda : a;
    const float *a5 = mr > 5 ? a + (size_t)5 * lda : a;
    __m256i m0 = _mm256_setzero_si256(), m1 = m0;
    if (!full) {
        m0 = _mm256_loadu_si256((const __m256i *)(mtab + 8 - (nr < 8 ? nr : 8)));
        m1 = _mm256_loadu_si256((const __m256i *)(nr > 8 ? mtab + 16 - nr : mtab + 8));
    }
    __m256 c00 = _mm256_setzero_ps(), c01 = c00, c10 = c00, c11 = c00;
    __m256 c20 = c00, c21 = c00, c30 = c00, c31 = c00, c40 = c00, c41 = c00;
    __m256 c50 = c00, c51 = c00;
#pragma GCC unroll 2
    for (int k = 0; k < K; k++) {
        const float *bk = b + (size_t)k * ldb;
        __m256 b0, b1;
        if (full) {
            b0 = _mm256_loadu_ps(bk);
            b1 = _mm256_loadu_ps(bk + 8);
        } else {
            b0 = _mm256_maskload_ps(bk, m0);
            b1 = _mm256_maskload_ps(bk + 8, m1);
        }
        __m256 av;
        av = _mm256_broadcast_ss(a0 + k);
        c00 = _mm256_fmadd_ps(av, b0, c00); c01 = _mm256_fmadd_ps(av, b1, c01);
        av = _mm256_broadcast_ss(a1 + k);
        c10 = _mm256_fmadd_ps(av, b0, c10); c11 = _mm256_fmadd_ps(av, b1, c11);
        av = _mm256_broadcast_ss(a2 + k);
        c20 = _mm256_fmadd_ps(av, b0, c20); c21 = _mm256_fmadd_ps(av, b1, c21);
        av = _mm256_broadcast_ss(a3 + k);
        c30 = _mm256_fmadd_ps(av, b0, c30); c31 = _mm256_fmadd_ps(av, b1, c31);
        av = _mm256_broadcast_ss(a4 + k);
        c40 = _mm256_fmadd_ps(av, b0, c40); c41 = _mm256_fmadd_ps(av, b1, c41);
        av = _mm256_broadcast_ss(a5 + k);
        c50 = _mm256_fmadd_ps(av, b0, c50); c51 = _mm256_fmadd_ps(av, b1, c51);
    }
    __m256 acc[MR][2] = {{c00, c01}, {c10, c11}, {c20, c21},
                         {c30, c31}, {c40, c41}, {c50, c51}};
    for (int r = 0; r < mr; r++)
        store_row(c + (size_t)r * ldc, acc[r][0], acc[r][1], nr, 0);
}

static void micro_direct_full(int K, const float *a, int lda, const float *b,
                              int ldb, float *c, int ldc, int mr) {
    micro_direct_impl(K, a, lda, b, ldb, c, ldc, mr, NR, 1);
}
static void micro_direct_tail(int K, const float *a, int lda, const float *b,
                              int ldb, float *c, int ldc, int mr, int nr) {
    micro_direct_impl(K, a, lda, b, ldb, c, ldc, mr, nr, 0);
}

void sgemm(int M, int N, int K, const float *A, const float *B, float *C) {
    if (M <= 0 || N <= 0) return;
    if (K <= 0) {
        memset(C, 0, sizeof(float) * (size_t)M * (size_t)N);
        return;
    }

    /* Small-matrix path: no packing at all. */
    if ((long)M * N * K <= 48L * 48 * 48) {
        for (int q = 0; q * NR < N; q++) {
            int nr = N - q * NR < NR ? N - q * NR : NR;
            for (int r0 = 0; r0 < M; r0 += MR) {
                int mr = M - r0 < MR ? M - r0 : MR;
                const float *ap = A + (size_t)r0 * K;
                const float *bp = B + q * NR;
                float *cp = C + (size_t)r0 * N + q * NR;
                if (nr == NR) micro_direct_full(K, ap, K, bp, N, cp, N, mr);
                else micro_direct_tail(K, ap, K, bp, N, cp, N, mr, nr);
            }
        }
        return;
    }

    int kcMax = K < KC ? K : KC;
    int nFull = N / NR;
    int nRem = N - nFull * NR;
    int nPad = nFull * NR + (nRem ? NR : 0);
    float *Bp = Bbuf;
    int dynamicB = 0;
    if (N > MAXN) {
        Bp = (float *)aligned_alloc(64, sizeof(float) * (size_t)kcMax * (size_t)nPad);
        dynamicB = 1;
    }
    if (!Bp) {
        /* Fallback (should not happen): plain triple loop. */
        for (int i = 0; i < M; i++)
            for (int j = 0; j < N; j++) {
                float acc = 0.0f;
                for (int k = 0; k < K; k++) acc += A[i * K + k] * B[k * N + j];
                C[i * N + j] = acc;
            }
        return;
    }

    int tailNv = nRem > NR8 ? 2 : 1;

    for (int pc = 0; pc < K; pc += KC) {
        int kc = K - pc < KC ? K - pc : KC;
        int accumulate = pc > 0;
        pack_B(kc, N, B + (size_t)pc * N, N, Bp);

        for (int q = 0; q < nFull; q++) {
            const float *bp = Bp + (size_t)q * kc * NR;
            for (int r0 = 0; r0 < M;) {
                int mrc = mrc_for(M - r0);
                tile(mrc, 2, kc, A + (size_t)r0 * K + pc, K, bp,
                     C + (size_t)r0 * N + q * NR, N, NR, accumulate);
                r0 += mrc;
            }
        }

        if (nRem) {
            const float *bp = Bp + (size_t)nFull * kc * NR;
            for (int r0 = 0; r0 < M;) {
                int mrc = mrc_for(M - r0);
                tile(mrc, tailNv, kc, A + (size_t)r0 * K + pc, K, bp,
                     C + (size_t)r0 * N + nFull * NR, N, nRem, accumulate);
                r0 += mrc;
            }
        }
    }

    if (dynamicB) free(Bp);
}
