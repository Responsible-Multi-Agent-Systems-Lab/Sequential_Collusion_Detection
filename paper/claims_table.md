# Claims table

Numbers are from LOCKED run 1 (`results/locked/locked_1_full_gbm.json`, design full_signal_boosting, hash
6cc622540eac3929, seeds 0-9, two-level bootstrap 95 % CI, 1000 resamples) unless marked
"validation" or tied to a named run (claims 18 and 19 come from the literature comparison). Synthetic data except where the
claim names the real tenders. Which of these become paper claims is the user's decision
(none chosen yet).

| # | Candidate claim | Status | Evidence |
|---|---|---|---|
| 1 | Same seed gives identical features across processes and worker counts | supported | `scripts/benchmark/check_determinism.py` |
| 2 | The identity-dependence detector beats the literature-screen GBM on held-out mechanisms | supported | macro LOMO AUC 0.870 [0.862, 0.878] vs 0.803 [0.792, 0.812]; paired difference +0.067 [0.060, 0.074] |
| 3 | It beats every single literature screen (CV, skewness, kurtosis, RD, RD-alt, gap, spread) | supported | paired differences +0.196 to +0.382, all CIs above 0 |
| 4 | Held-out rotation, price fixing, complementary bidding and cover bidding are detected with AUC ≥ 0.85, including unseen sizes and spreads | supported | worst condition: 0.939 / 0.963 / 0.947 / 0.921 |
| 5 | False alarms stay ≤ 10 % on every honest test set (unseen sizes and spreads, high markup, capacity effects, noisy estimates) | supported for the all-mechanism model | max 0.075 [0.050, 0.105] (sizes); the LOMO models reach 0.116 on sizes |
| 6 | Precision@10 % exceeds the base rate (0.167) for every held-out mechanism | supported | lowest 0.378 [0.335, 0.418] (partial_fringe) |
| 7 | All eight held-out mechanisms reach AUC ≥ 0.85 (criterion C1) | NOT supported | partial_fringe 0.672, bid_suppression 0.744, noisy_defecting 0.823, intermittent 0.849 at unseen spreads |
| 8 | Uniform-markup collusion is not identifiable from bids alone | consistent (negative control) | AUC 0.478 [0.450, 0.503], alarm 0.047 |
| 9 | Within-market change scans and the sequential layer (CUSUM, HMM) add detection power | NOT supported (validation) | change_gbm 0.494, seq_gbm 0.549; dropping them changes full_signal_boosting by ≤ 0.002 |
| 10 | The within-firm time-shuffle null improves the dependence features | supported (validation) | dep_gbm 0.771 → 0.826; full_signal_boosting 0.847 → 0.862 |
| 12 | Epidemic (window) change scans improve detection of intermittent cartels | NOT supported (validation) | W2-3: intermittent 0.856 → 0.856, macro 0.862 → 0.861; W2-1 and W2-2 falsified at prototype |
| 11 | A knowledge-directed tail score, participation features or monotone constraints help held-out mechanisms | NOT supported (validation) | I2 and I4: macro changes ≤ +0.005 within CI; mixed per mechanism |
| 13 | On real data (tender-level leave-one-dataset-out), pair features from other tenders improve on the literature-screen model | supported for Italy only | REAL run 1: Italy +0.144 [0.078, 0.234] |
| 16 | The within-firm (second) null improves the full detector | supported (validation paired; locked unpaired) | validation paired difference single_null_boosting - full_signal_boosting -0.014 [-0.019, -0.008]; locked run 2 `single_null_boosting` 0.856 [0.846, 0.866] vs locked run 1 `full_signal_boosting` 0.870 [0.862, 0.878], CIs overlap slightly; a paired locked comparison was not run |
| 17 | A plain logistic model on the literature and dependence features matches the gradient-boosted detector | supported (locked, unpaired) | locked run 3 `logistic_dependence` macro AUC 0.862 [0.854, 0.869] vs run 1 `full_signal_boosting` 0.870 [0.862, 0.878], CIs overlap; macro precision@10 % 0.805 vs 0.766; validation-tuned (validation 0.864, locked 0.862); paired locked comparison not run |
| 18 | `bandit_selected_boosting` (bandit-selected screen subset) matches the other detectors on a locked run | supported (locked run 4, C1 not met) | macro LOMO AUC 0.872 [0.863, 0.880] vs lit GBM 0.803 [0.792, 0.812]; macro precision@10 % 0.772 [0.757, 0.788]; C2 to C4 met |
| 19 | Our four detectors beat nine adapted published methods on simulated markets | supported (validation, 10 seeds) | macro LOMO AUC 0.848 to 0.864 vs best published `pub:ml_screens` 0.806 [0.795, 0.816] (LIT-1); adaptations are ours, not the authors' code |
| 25 | A cartel agent that learns can mostly evade our four detectors in simulation | supported on simulated markets only, with limits | default cartel evaded all four detectors in 13.3% of 60 held-out markets (expected overcharge 1.3%); learned cartel (winner inflation up to 25%, cover gap up to 25%) in 68.3% (expected overcharge 12.8%); frozen regulator, proxy reward, one scheme, 60 held-out markets |
| 26 | A regulator that retrains on the cartel's markets reduces but does not close the evasion hole | supported on simulated markets, with limits | the cartel's chosen setting was the same every round (winner inflation up to 25%, cover gap up to 25%, the edge of the grid). Its evasion of fresh markets fell from 65% against the original regulator to 47% after one retraining, then stayed between 38% and 43% for the next 5 rounds; the default cartel was evading 3% by the end. Honest markets with no alarm fell from 80% to 57%; 60 held-out markets per rate, one run, cartel setting at the edge of the grid; repeated in claim 27 |
| 27 | The arms-race result repeats across seeds, and a wider grid changes it | supported on simulated markets, with limits | 5 runs on the original 5x5 grid: evasion 67% against the original regulator (range 65 to 68%), 51% after the first retraining (47 to 57%), 43% after the last (35 to 53%); default cartel 8% (3 to 13%); honest markets with no alarm 87% to 68% (57 to 75% at the end); the cartel's best setting was at the grid edge in 5 of 5 runs. 3 runs on an 8x8 grid reaching 40%: evasion 78% (72 to 85%) against the original regulator, 38% after the first retraining, 24% after the last (17 to 32%); default cartel 17% (10 to 23%); honest no-alarm 84% to 68%; best setting off the edge in 3 of 3. 60 held-out markets per rate, regulator's own fitting not varied |
| 28 | In simulated markets the auction rule changes the buyer's price more than a cartel does, and detectors trained on first-price markets false-alarm under the price-floor rule | supported on simulated markets, with limits | honest markets cost 98.6% (first price), 115.4% (average bid) and 102.9% (price floor) of the estimate; the learned cartel's extra price was +5.3% (-0.4 to +11.7), +6.3% (+2.1 to +10.6) and +3.9% (-0.2 to +8.4); our four detectors alarmed on 10%, 15% and 50% of honest markets; 20 markets per kind, one run, one cartel size |
| 29 | With learning members who may defect, the simulated cartel does not hold under our payoff and enforcement assumptions, the price stays near the honest price, and price wars lower detector alarms | supported on simulated markets, with strong assumption limits | defection 42 to 100% of decisions in all 6 settings (3 learning runs each); price 96 to 98% of the estimate against 100.2% (size 4) and 107.0% (size 12) for the imposed cartel; detectors alarmed on 54 to 76% of markets with no enforcement and 16 to 24% with a 10-tender war, against 12% with no cartel; results follow from the payoff split and enforcement rule, small tabular learners, 60 test markets |

## Limitations (state in any write-up)

- Small cartels in a large competitive fringe (2-3 firms), bid suppression (when held out) and noisy/defecting cartels stay below AUC 0.85.
- Detection of bid suppression under LOMO relies on signals the other mechanisms share; its own signal (missing bids) is not learned when it is held out.
- The detector is a market-level score; it does not identify cartel members.
- Uniform-markup collusion is out of scope (identification limit without cost data).
- Cartels are imposed, not equilibrium behaviour; mechanism parameter ranges are design choices.
