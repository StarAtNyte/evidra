/* Single-precision matrix multiply, row-major: C = A * B.
 * A is M x K, B is K x N, C is M x N. C must be fully overwritten (do not accumulate).
 * Baseline: the naive triple loop. */
void sgemm(int M, int N, int K, const float *A, const float *B, float *C) {
    for (int i = 0; i < M; i++) {
        for (int j = 0; j < N; j++) {
            float acc = 0.0f;
            for (int k = 0; k < K; k++) acc += A[i * K + k] * B[k * N + j];
            C[i * N + j] = acc;
        }
    }
}
