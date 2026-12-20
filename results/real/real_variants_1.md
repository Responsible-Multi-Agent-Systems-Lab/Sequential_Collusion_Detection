# IMP-1: variants of our detectors on real windows

note: IMP-1 pre-registered 2026-11-02, approved by user

## brazil

| detector | AUC |
|---|---|
| ens:stat_auc+cv|VA | 0.921 [0.724, 0.945] |
| pub:variance_screen | 0.897 [0.570, 0.932] |
| pub:variance_screen|VA | 0.897 [0.570, 0.932] |
| ens:full_gbm+cv | 0.897 [0.570, 0.932] |
| ens:full_gbm+cv|VA | 0.897 [0.570, 0.932] |
| ens:previous+cv | 0.897 [0.570, 0.932] |
| ens:previous+cv|VA | 0.897 [0.570, 0.932] |
| ens:rl_screens+cv | 0.897 [0.570, 0.932] |
| ens:rl_screens+cv|VA | 0.897 [0.570, 0.932] |
| ens:stat_auc+cv | 0.842 [0.463, 0.895] |
| previous | 0.738 [0.444, 0.863] |
| stat_auc|VA | 0.725 [0.590, 0.791] |
| rl_screens | 0.707 [0.441, 0.865] |
| full_gbm | 0.691 [0.416, 0.828] |
| previous|VA | 0.641 [0.357, 0.821] |
| stat_auc | 0.635 [0.410, 0.805] |
| full_gbm|VA | 0.609 [0.343, 0.746] |
| rl_screens|VA | 0.577 [0.302, 0.763] |

| paired AUC difference (a-b) | value [95% CI] |
|---|---|
| full_gbm|VA-full_gbm | -0.082 [-0.212, 0.032] |
| ens:full_gbm+cv-full_gbm | 0.205 [0.043, 0.374] |
| ens:full_gbm+cv|VA-full_gbm | 0.205 [0.043, 0.374] |
| previous|VA-previous | -0.097 [-0.244, 0.129] |
| ens:previous+cv-previous | 0.159 [0.021, 0.301] |
| ens:previous+cv|VA-previous | 0.159 [0.021, 0.301] |
| stat_auc|VA-stat_auc | 0.090 [-0.134, 0.324] |
| ens:stat_auc+cv-stat_auc | 0.207 [-0.032, 0.344] |
| ens:stat_auc+cv|VA-stat_auc | 0.287 [0.066, 0.438] |
| rl_screens|VA-rl_screens | -0.130 [-0.264, 0.004] |
| ens:rl_screens+cv-rl_screens | 0.190 [-0.021, 0.341] |
| ens:rl_screens+cv|VA-rl_screens | 0.190 [-0.021, 0.341] |
| ens:full_gbm+cv-pub:variance_screen | 0.000 [0.000, 0.000] |
| ens:full_gbm+cv|VA-pub:variance_screen | 0.000 [0.000, 0.000] |
| full_gbm|VA-pub:variance_screen | -0.288 [-0.459, -0.089] |
| ens:previous+cv-pub:variance_screen | 0.000 [0.000, 0.000] |
| ens:previous+cv|VA-pub:variance_screen | 0.000 [0.000, 0.000] |
| previous|VA-pub:variance_screen | -0.256 [-0.465, -0.003] |
| ens:stat_auc+cv-pub:variance_screen | -0.055 [-0.160, 0.000] |
| ens:stat_auc+cv|VA-pub:variance_screen | 0.025 [0.004, 0.187] |
| stat_auc|VA-pub:variance_screen | -0.172 [-0.261, 0.087] |
| ens:rl_screens+cv-pub:variance_screen | 0.000 [0.000, 0.000] |
| ens:rl_screens+cv|VA-pub:variance_screen | 0.000 [0.000, 0.000] |
| rl_screens|VA-pub:variance_screen | -0.320 [-0.531, -0.080] |

## italy

| detector | AUC |
|---|---|
| ens:stat_auc+cv|VA | 0.695 [0.546, 0.817] |
| stat_auc|VA | 0.651 [0.513, 0.767] |
| ens:previous+cv|VA | 0.648 [0.474, 0.777] |
| ens:rl_screens+cv|VA | 0.632 [0.439, 0.775] |
| ens:full_gbm+cv|VA | 0.627 [0.432, 0.766] |
| ens:rl_screens+cv | 0.622 [0.431, 0.762] |
| ens:full_gbm+cv | 0.621 [0.430, 0.760] |
| pub:variance_screen | 0.620 [0.427, 0.762] |
| pub:variance_screen|VA | 0.620 [0.427, 0.762] |
| ens:stat_auc+cv | 0.618 [0.423, 0.758] |
| stat_auc | 0.596 [0.467, 0.723] |
| ens:previous+cv | 0.590 [0.401, 0.729] |
| rl_screens|VA | 0.552 [0.375, 0.686] |
| previous|VA | 0.549 [0.413, 0.689] |
| full_gbm|VA | 0.500 [0.362, 0.644] |
| full_gbm | 0.476 [0.347, 0.629] |
| rl_screens | 0.432 [0.330, 0.579] |
| previous | 0.414 [0.303, 0.580] |

| paired AUC difference (a-b) | value [95% CI] |
|---|---|
| full_gbm|VA-full_gbm | 0.025 [-0.084, 0.144] |
| ens:full_gbm+cv-full_gbm | 0.146 [-0.124, 0.344] |
| ens:full_gbm+cv|VA-full_gbm | 0.151 [-0.116, 0.352] |
| previous|VA-previous | 0.134 [-0.011, 0.273] |
| ens:previous+cv-previous | 0.176 [-0.117, 0.387] |
| ens:previous+cv|VA-previous | 0.234 [-0.020, 0.432] |
| stat_auc|VA-stat_auc | 0.056 [-0.036, 0.139] |
| ens:stat_auc+cv-stat_auc | 0.023 [-0.221, 0.218] |
| ens:stat_auc+cv|VA-stat_auc | 0.099 [-0.051, 0.222] |
| rl_screens|VA-rl_screens | 0.120 [-0.057, 0.230] |
| ens:rl_screens+cv-rl_screens | 0.190 [-0.095, 0.398] |
| ens:rl_screens+cv|VA-rl_screens | 0.200 [-0.082, 0.416] |
| ens:full_gbm+cv-pub:variance_screen | 0.001 [-0.005, 0.009] |
| ens:full_gbm+cv|VA-pub:variance_screen | 0.006 [-0.005, 0.028] |
| full_gbm|VA-pub:variance_screen | -0.120 [-0.323, 0.145] |
| ens:previous+cv-pub:variance_screen | -0.031 [-0.094, 0.016] |
| ens:previous+cv|VA-pub:variance_screen | 0.028 [-0.047, 0.135] |
| previous|VA-pub:variance_screen | -0.072 [-0.269, 0.184] |
| ens:stat_auc+cv-pub:variance_screen | -0.002 [-0.011, 0.004] |
| ens:stat_auc+cv|VA-pub:variance_screen | 0.074 [-0.025, 0.218] |
| stat_auc|VA-pub:variance_screen | 0.031 [-0.164, 0.252] |
| ens:rl_screens+cv-pub:variance_screen | 0.002 [-0.003, 0.009] |
| ens:rl_screens+cv|VA-pub:variance_screen | 0.011 [-0.004, 0.039] |
| rl_screens|VA-pub:variance_screen | -0.068 [-0.299, 0.174] |

## japan

| detector | AUC |
|---|---|
| ens:stat_auc+cv | 0.730 [0.656, 0.800] |
| ens:stat_auc+cv|VA | 0.717 [0.637, 0.788] |
| ens:previous+cv|VA | 0.686 [0.602, 0.758] |
| ens:previous+cv | 0.684 [0.600, 0.755] |
| ens:full_gbm+cv|VA | 0.684 [0.599, 0.755] |
| ens:rl_screens+cv|VA | 0.683 [0.599, 0.755] |
| ens:rl_screens+cv | 0.683 [0.599, 0.755] |
| ens:full_gbm+cv | 0.683 [0.599, 0.754] |
| pub:variance_screen | 0.683 [0.599, 0.755] |
| pub:variance_screen|VA | 0.683 [0.599, 0.755] |
| rl_screens|VA | 0.670 [0.580, 0.741] |
| previous|VA | 0.664 [0.553, 0.741] |
| stat_auc|VA | 0.637 [0.549, 0.728] |
| full_gbm|VA | 0.623 [0.524, 0.696] |
| previous | 0.565 [0.470, 0.642] |
| stat_auc | 0.559 [0.472, 0.642] |
| rl_screens | 0.483 [0.383, 0.567] |
| full_gbm | 0.448 [0.369, 0.519] |

| paired AUC difference (a-b) | value [95% CI] |
|---|---|
| full_gbm|VA-full_gbm | 0.175 [0.090, 0.254] |
| ens:full_gbm+cv-full_gbm | 0.235 [0.109, 0.367] |
| ens:full_gbm+cv|VA-full_gbm | 0.236 [0.109, 0.367] |
| previous|VA-previous | 0.099 [0.040, 0.157] |
| ens:previous+cv-previous | 0.119 [-0.013, 0.260] |
| ens:previous+cv|VA-previous | 0.122 [-0.010, 0.261] |
| stat_auc|VA-stat_auc | 0.077 [0.025, 0.139] |
| ens:stat_auc+cv-stat_auc | 0.171 [0.052, 0.289] |
| ens:stat_auc+cv|VA-stat_auc | 0.158 [0.065, 0.258] |
| rl_screens|VA-rl_screens | 0.187 [0.101, 0.272] |
| ens:rl_screens+cv-rl_screens | 0.200 [0.060, 0.348] |
| ens:rl_screens+cv|VA-rl_screens | 0.200 [0.059, 0.349] |
| ens:full_gbm+cv-pub:variance_screen | 0.000 [-0.001, 0.001] |
| ens:full_gbm+cv|VA-pub:variance_screen | 0.001 [-0.000, 0.002] |
| full_gbm|VA-pub:variance_screen | -0.060 [-0.201, 0.057] |
| ens:previous+cv-pub:variance_screen | 0.001 [-0.001, 0.003] |
| ens:previous+cv|VA-pub:variance_screen | 0.003 [-0.000, 0.008] |
| previous|VA-pub:variance_screen | -0.019 [-0.169, 0.097] |
| ens:stat_auc+cv-pub:variance_screen | 0.048 [0.022, 0.076] |
| ens:stat_auc+cv|VA-pub:variance_screen | 0.034 [-0.025, 0.088] |
| stat_auc|VA-pub:variance_screen | -0.046 [-0.174, 0.071] |
| ens:rl_screens+cv-pub:variance_screen | 0.000 [-0.001, 0.001] |
| ens:rl_screens+cv|VA-pub:variance_screen | 0.000 [-0.000, 0.002] |
| rl_screens|VA-pub:variance_screen | -0.013 [-0.144, 0.095] |
