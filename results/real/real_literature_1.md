# Literature detectors on real data, LODO run 1

note: approved by user 2026-11-02 (run on Japan, Italy, Brazil)

## held out: brazil (101 tenders, 33 collusive)

| design | AUC | prec@10% | TPR@5%FA | FA | base |
|---|---|---|---|---|---|
| real_lit_gbm | 0.755 [0.623, 0.849] | 0.400 [0.000, 0.700] | 0.606 [0.300, 0.692] | 0.279 [0.145, 0.429] | 0.327 |
| single:scr_cv | 0.873 [0.827, 0.964] | 0.700 [0.300, 1.000] | 0.091 [0.000, 0.267] | 0.029 [0.000, 0.058] | 0.327 |
| single:scr_rd | 0.740 [0.556, 0.813] | 0.800 [0.000, 1.000] | 0.121 [0.000, 0.184] | 0.015 [0.000, 0.051] | 0.327 |
| pub:mixture_cluster | 0.652 [0.515, 0.844] | 0.400 [0.000, 0.700] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.327 |
| pub:isolation_forest | 0.483 [0.242, 0.584] | 0.400 [0.100, 0.700] | 0.121 [0.062, 0.286] | 0.074 [0.015, 0.147] | 0.327 |

| paired AUC difference to real_lit_gbm | value [95% CI] |
|---|---|
| real_lit_gbm-single:scr_cv | -0.118 [-0.229, -0.082] |
| real_lit_gbm-single:scr_rd | 0.015 [-0.072, 0.196] |
| real_lit_gbm-pub:mixture_cluster | 0.103 [-0.048, 0.172] |
| real_lit_gbm-pub:isolation_forest | 0.272 [0.075, 0.534] |

## held out: italy (278 tenders, 143 collusive)

| design | AUC | prec@10% | TPR@5%FA | FA | base |
|---|---|---|---|---|---|
| real_lit_gbm | 0.635 [0.492, 0.770] | 0.643 [0.464, 0.857] | 0.049 [0.019, 0.088] | 0.030 [0.000, 0.085] | 0.514 |
| single:scr_cv | 0.630 [0.464, 0.792] | 0.500 [0.143, 0.964] | 0.070 [0.000, 0.182] | 0.044 [0.000, 0.124] | 0.514 |
| single:scr_rd | 0.519 [0.402, 0.655] | 0.536 [0.250, 0.821] | 0.070 [0.030, 0.126] | 0.030 [0.000, 0.062] | 0.514 |
| pub:mixture_cluster | 0.570 [0.440, 0.669] | 0.679 [0.357, 0.893] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.514 |
| pub:isolation_forest | 0.430 [0.320, 0.571] | 0.464 [0.179, 0.821] | 0.161 [0.083, 0.232] | 0.193 [0.067, 0.319] | 0.514 |

| paired AUC difference to real_lit_gbm | value [95% CI] |
|---|---|
| real_lit_gbm-single:scr_cv | 0.005 [-0.087, 0.105] |
| real_lit_gbm-single:scr_rd | 0.116 [-0.062, 0.253] |
| real_lit_gbm-pub:mixture_cluster | 0.065 [-0.127, 0.269] |
| real_lit_gbm-pub:isolation_forest | 0.205 [0.006, 0.393] |

## held out: japan (1080 tenders, 123 collusive)

| design | AUC | prec@10% | TPR@5%FA | FA | base |
|---|---|---|---|---|---|
| real_lit_gbm | 0.674 [0.606, 0.737] | 0.213 [0.139, 0.296] | 0.407 [0.333, 0.485] | 0.212 [0.166, 0.260] | 0.114 |
| single:scr_cv | 0.739 [0.673, 0.794] | 0.213 [0.130, 0.315] | 0.122 [0.063, 0.193] | 0.061 [0.042, 0.084] | 0.114 |
| single:scr_rd | 0.620 [0.560, 0.677] | 0.148 [0.074, 0.204] | 0.065 [0.026, 0.113] | 0.073 [0.060, 0.090] | 0.114 |
| pub:mixture_cluster | 0.720 [0.658, 0.778] | 0.213 [0.130, 0.315] | 0.024 [0.000, 0.057] | 0.016 [0.007, 0.026] | 0.114 |
| pub:isolation_forest | 0.505 [0.451, 0.562] | 0.111 [0.046, 0.185] | 0.073 [0.028, 0.117] | 0.089 [0.067, 0.110] | 0.114 |

| paired AUC difference to real_lit_gbm | value [95% CI] |
|---|---|
| real_lit_gbm-single:scr_cv | -0.065 [-0.108, -0.021] |
| real_lit_gbm-single:scr_rd | 0.053 [-0.003, 0.113] |
| real_lit_gbm-pub:mixture_cluster | -0.046 [-0.089, -0.005] |
| real_lit_gbm-pub:isolation_forest | 0.169 [0.061, 0.265] |
