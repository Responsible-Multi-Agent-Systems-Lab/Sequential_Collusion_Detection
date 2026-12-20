# Literature comparison (validation, seeds 0-9, reference full_gbm)

| detector | macro LOMO AUC | worst scheme AUC | macro prec@10% | TPR@5%FA | balanced acc. | highest FA | paired AUC diff to ref |
|---|---|---|---|---|---|---|---|
| full_gbm | 0.862 [0.853, 0.871] | 0.668 | 0.810 [0.794, 0.826] | 0.607 | 0.774 | 0.073 | - |
| ens:stat_auc+cv | 0.808 [0.794, 0.822] | 0.596 | 0.734 [0.699, 0.766] | 0.503 | 0.720 | 0.082 | -0.053 [-0.063, -0.044] |
| ens:rl_screens+cv | 0.794 [0.780, 0.809] | 0.593 | 0.681 [0.656, 0.716] | 0.474 | 0.699 | 0.095 | -0.068 [-0.077, -0.058] |
| ens:full_gbm+cv | 0.793 [0.779, 0.809] | 0.591 | 0.686 [0.658, 0.720] | 0.470 | 0.700 | 0.087 | -0.068 [-0.078, -0.059] |
| ens:previous+cv | 0.783 [0.769, 0.797] | 0.583 | 0.667 [0.637, 0.705] | 0.455 | 0.692 | 0.098 | -0.079 [-0.088, -0.069] |
| pub:variance_screen | 0.651 [0.633, 0.670] | 0.525 | 0.415 [0.384, 0.454] | 0.212 | 0.569 | 0.102 | -0.211 [-0.226, -0.197] |

Per-scheme AUC:

| detector | bid_suppression | complementary | cover_bidding | intermittent | noisy_defecting | partial_fringe | price_fixing | rotation |
|---|---|---|---|---|---|---|---|---|
| full_gbm | 0.751 | 0.957 | 0.945 | 0.856 | 0.794 | 0.668 | 0.972 | 0.951 |
| ens:full_gbm+cv | 0.720 | 0.858 | 0.891 | 0.781 | 0.763 | 0.591 | 0.888 | 0.854 |
| ens:previous+cv | 0.716 | 0.838 | 0.887 | 0.770 | 0.755 | 0.583 | 0.869 | 0.844 |
| ens:stat_auc+cv | 0.732 | 0.878 | 0.902 | 0.795 | 0.765 | 0.596 | 0.913 | 0.886 |
| ens:rl_screens+cv | 0.719 | 0.859 | 0.892 | 0.782 | 0.765 | 0.593 | 0.888 | 0.855 |
| pub:variance_screen | 0.657 | 0.635 | 0.760 | 0.633 | 0.656 | 0.525 | 0.677 | 0.664 |