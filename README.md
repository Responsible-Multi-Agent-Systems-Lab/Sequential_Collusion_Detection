# The Auction Desk: code and paper for the AAMAS 2027 demonstration track

A public buyer opens sealed bids and must decide, tender after tender, whether the contest before it is honest or rigged.
Published detectors answer well when the scheme is the one they expect and poorly when it is not. This repository holds the
**Auction Desk**, an interactive testbed in which our four detectors and nine re-implemented published methods watch the same
public bids against the same alarm line, a learning cartel tries to evade them, and a regulator retrains in response. It also
holds the benchmark and the detectors behind it, and the paper (`paper/`).

Trained on simulated markets alone and tested on schemes held out of training, our detectors reach a macro
leave-one-scheme-out AUC of 0.848 to 0.864, against 0.806 for the best published method. On honest markets of unseen sizes
their false alarms stay below 10 %, and on real Italian tenders their pair features improve on a literature-screen model by
0.144 AUC. When a cartel learns to evade them, a regulator that retrains narrows the gap.

> **To see the new frontend (the auction-hall demo), start the backend (see Quick start) and open
> `http://localhost:8000/?demo=1`.** The address without `?demo=1` opens the older interactive desk.

## Contents

1. [Quick start](#quick-start)
2. [From the paper to the code](#from-the-paper-to-the-code)
3. [Architecture and why it detects better](#architecture-and-why-it-detects-better)
4. [Results](#results)
5. [The demo](#the-demo)
6. [Repository layout](#repository-layout)
7. [Data and detector names](#data-and-detector-names)

## Quick start

Run everything from the repository root. Python 3.10 or later and Node 20 or later.

```bash
pip install -r requirements.txt

# 1. build the cached features the detectors are fitted on (once; a few minutes)
python scripts/benchmark/build_features.py --seeds 0 --splits tuning,calib

# 2. build the frontend (once)
cd aamas_upgrade/frontend_three && npm install && npm run build && cd ../..

# 3. start the backend; it also serves the built frontend
python -m uvicorn aamas_upgrade.backend.app:app --port 8000      # or aamas_upgrade/start.ps1 on Windows
```

**Open `http://localhost:8000/?demo=1`** for the new frontend, the hands-free auction-hall demonstration (press **Start demo** once;
it then plays by itself for about six minutes). `http://localhost:8000/` without `?demo=1` opens the older interactive desk. The first request that needs the detectors fits
them (about 15 seconds) and caches them in `demo/models/`.

```bash
python -m pytest -q                                      # Python tests
cd aamas_upgrade/frontend_three && npm test              # frontend tests
python scripts/benchmark/check_determinism.py            # the same seed gives identical features across processes
```

## From the paper to the code

| In the paper | Where it is |
|---|---|
| Figure 1 (architecture) | `paper/figures/architecture_wide.pdf` |
| Simulator: 12 firms, 30 tenders, eight schemes, honest markets | `bidrig/simulator.py`, `bidrig/collusion.py`, `demo/backend/service.py` |
| 50 features in four signal groups (21, 22, 4, 3) | `bidrig/features/` (`literature.py`, `dependence.py`, `change.py`, `sequential.py`) |
| Our four detectors | `bidrig/detectors/` (`gbm_groups.py`, `single_null_boosting.py`, `logistic_dependence.py`, `bandit_selected_boosting.py`) |
| Nine re-implemented published methods | `bidrig/detectors/published_methods.py` |
| Alarm line at 5 % false alarms from the tenth tender | `bidrig/protocol.py`, `demo/backend/service.py` |
| Table 1 (AUC of all 13 detectors, per scheme) | `results/literature/literature_comparison_lit_cmp_v1.md`, produced by `scripts/literature/run_literature_comparison.py` |
| Locked-run numbers quoted in Section 3 | `results/locked/`, `paper/claims_table.md` |
| Learning cartel (UCB1 over 25 cover-bidding settings) | `demo/backend/agent.py`, `scripts/tools/train_cartel_agent.py`, `demo/backend/agent_policy.json` |
| Arms race: regulator retrains on the cartel's markets | `aamas_upgrade/arms_race.py`, `aamas_upgrade/run_arms_race.py`, `aamas_upgrade/results/` |
| Cartel members who may defect | `aamas_upgrade/defect.py`, `aamas_upgrade/run_defection.py` |
| Buyer's side: first price, average bid, price floor | `aamas_upgrade/buyer.py`, `aamas_upgrade/run_buyer.py` |
| "Be the regulator" and "Why this score?" | `aamas_upgrade/regulate.py`, `aamas_upgrade/explain.py` |
| Hands-free demo and its comparison cards | `aamas_upgrade/frontend_three/src/Demo.tsx`, `scripts/tools/make_demo_tour.py`, `scripts/tools/make_demo_compare.py` |
| Real Italian tenders | `bidrig/realdata.py`, `scripts/real_data/run_real_lodo.py` (the data and their results are not included) |

Every number in the paper is a row of `paper/claims_table.md`, with the file it came from.

## Architecture and why it detects better

A market goes through four stages (Figure 1 of the paper):

1. **The public record.** The simulator releases only the sealed bids, the buyer's estimate and who placed each bid. The cartel's
   members and the tenders in which they colluded stay in a hidden truth, shown only by the regulator's lens.
2. **Fifty features in four groups.** 21 literature screens (functions of one tender's bids), 22 dependence statistics (functions
   of which firm placed which bid across tenders), 4 change statistics and 3 sequential statistics.
3. **Detectors.** Our four use boosted trees, logistic regression, or a bandit that selects signal groups. Nine published methods
   are re-implemented for comparison (not the authors' code).
4. **One alarm line.** Every detector alarms when its score passes a threshold fixed at 5 % false alarms on honest simulated
   markets, so the comparison is at an equal false-alarm rate.

What lifts the AUC is the **dependence group**. With residual `r_ti = log(b_ti / e_t) - median_j log(b_tj / e_t)` and, for two firms
that bid together in `n_ij` tenders, `z_ij = arctanh(rho_ij) * sqrt(n_ij - 3)`, the pair statistic is close to standard normal for
independent bidders whatever the market size. Each dependence statistic is standardised against 30 shuffles of every firm's
residuals across its own tenders, which keeps each firm's own behaviour and breaks coordination within a tender. A screen of one
tender's spread cannot see who placed which bid; by the Neyman-Pearson lemma a test on bids with identities is at least as
powerful at every false-alarm rate, so its AUC cannot be lower. The measurements agree (locked run unless stated):

| Check | Result |
|---|---|
| Dependence detector against the literature-screen model | 0.870 against 0.803, paired difference +0.067 [0.060, 0.074] |
| Against each single literature screen | +0.196 to +0.382, all intervals above 0 |
| Within-firm null (validation) | dependence model 0.771 to 0.826; full detector 0.847 to 0.862 |
| Logistic model on the same features | 0.862, against 0.870 for boosted trees: the gain is in the features |
| Dropping the change and sequential groups (validation) | changes the AUC by at most 0.002 |

## Results

**Table 1.** Simulated markets, validation split, 10 seeds, macro AUC over the eight held-out schemes (95 % intervals).

| Detector | Macro AUC | Worst scheme | TPR at 5 % false alarms |
|---|---|---|---|
| `logistic_dependence` (ours) | 0.864 [0.856, 0.871] | 0.673 | 0.614 |
| `bandit_selected_boosting` (ours) | 0.863 [0.855, 0.871] | 0.672 | 0.610 |
| `full_signal_boosting` (ours) | 0.862 [0.853, 0.871] | 0.668 | 0.607 |
| `single_null_boosting` (ours) | 0.848 [0.839, 0.855] | 0.647 | 0.568 |
| `ml_screens` | 0.806 [0.795, 0.816] | 0.562 | 0.512 |
| `relative_distance` | 0.676 [0.662, 0.691] | 0.544 | 0.279 |
| `variance_screen` | 0.651 [0.633, 0.670] | 0.525 | 0.212 |
| `isolation_forest` | 0.622 [0.603, 0.643] | 0.471 | 0.250 |
| `mixture_cluster` | 0.592 [0.568, 0.616] | 0.506 | 0.161 |
| `benford` | 0.582 [0.566, 0.597] | 0.496 | 0.148 |
| `cobidding_network` | 0.508 [0.491, 0.523] | 0.489 | 0.087 |
| `bayesian_sequential` | 0.494 [0.478, 0.510] | 0.471 | 0.093 |
| `randomisation_groups` | 0.445 [0.420, 0.471] | 0.228 | 0.054 |

Locked test runs (one per frozen detector, seeds 0 to 9): macro AUC 0.870 [0.862, 0.878] for `full_signal_boosting`, 0.856 for
`single_null_boosting`, 0.862 for `logistic_dependence` and 0.872 for `bandit_selected_boosting`. For `full_signal_boosting`,
rotation, price fixing, complementary and cover bidding stay at or above 0.92 in every condition, and the highest false-alarm
rate on any honest set is 0.075.

**Adaptive cartel (simulation).** A UCB1 cartel agent that practised on 500 markets evaded all four of our detectors in 68.3 % of
60 held-out markets, against 13.3 % for the default cartel. When the regulator retrains on the cartel's markets, evasion falls
from 67 % to 43 % on average over five runs. Both results are on simulated markets with a frozen or retrained regulator and a
proxy reward; see `paper/claims_table.md` (claims 25 to 27) for the limits.

**Real tenders.** On Italian tenders, scored at tender level with the dataset held out of training, adding pair features from other
tenders improves on the literature-screen model by 0.144 AUC (95 % interval 0.078 to 0.234).

## The demo

`http://localhost:8000/?demo=1` plays seven scenes with captions: an honest market, a cartel that is caught, the same scheme done
carefully, the cartel that learned, the arms race, a summary, and a comparison card after each story. The auction hall shows
firms at desks sending sealed envelopes to a bid box, paddles raised for each bid, a gavel and a "sold" stamp, a red thread
joining cartel members when the regulator's lens is on, a gallery of dials for our four detectors, a round-by-round graph of the
bids and the alarm timeline (caught, missed, false alarm, not scored). Space pauses, the right arrow skips ahead, `Esc` stops,
`F` is full screen, and `&scene=N` starts at scene N. Add `&quick=1` (`http://localhost:8000/?demo=1&quick=1`) for a paced version of about two minutes ten seconds: the honest market in
30 seconds and a 10-second result slide for the presenter to explain, then the three cartel stories in about 90 seconds (the first gets
the most time and its own result slide), ending on a longer closing result.

`http://localhost:8000/` is the interactive desk: run a market, scrub the tenders, switch on the regulator's lens, open every
detector, play the cartel or the regulator, or compare auction rules. The tour markets are the best of 100 seeds for our
detectors and each caption says so.

## Repository layout

```
bidrig/              simulator, collusion schemes, features, detectors, protocol and metrics
demo/backend/        FastAPI service: simulation and scoring, the learning cartel agent, tour stories
aamas_upgrade/       the testbed: arms race, defection, buyer rules, explanations, the app (backend/) and the React frontend (frontend_three/)
scripts/             benchmark/ literature/ real_data/ retraining/ tools/
tests/               pytest tests (tests/aamas_upgrade for the testbed) and tests/golden reference scores
results/             logged results behind the paper's tables
paper/               paper.tex, References.bib, aamas.cls, figures/, the compiled PDF, claims_table.md
```

## Data and detector names

- The real tender data are **not included** (their licence has not been cleared for redistribution). The loaders expect them in
  `data/real/` (set `BIDRIG_REAL_DATA` to use another folder); the code that does not touch them runs without.
- The cached features (`cache/`) and fitted models (`demo/models/`) are rebuilt by the commands above and are git-ignored.
- Our four detectors were renamed: `full_gbm` is `full_signal_boosting`, `previous` is `single_null_boosting`, `stat_auc` is
  `logistic_dependence` and `rl_screens` is `bandit_selected_boosting`. Saved results keep the old names; `bidrig/detectors/names.py`
  translates them.
- The code is released under the MIT licence (`LICENSE`); the paper in `paper/` is separate.

## The paper

`paper/` holds the AAMAS 2027 demonstration-track paper: `paper.tex` (source), `References.bib`, the official `aamas.cls`, `by.pdf` and
`by.eps` (licence badge), `figures/architecture_wide.pdf` (Figure 1) and `The_Auction_Desk_AAMAS_2027_Demo.pdf` (the compiled paper).
`claims_table.md` lists the logged result behind each number.

To rebuild it, open the folder as an Overleaf project (or run `pdflatex` and `bibtex` on `paper.tex`). It also needs
`ACM-Reference-Format.bst`, which comes with the official AAMAS template and is not included here.

## Authors

Lohit Vijayabaskar,
Tarun Pradeep Krishnamurthy,
Jayati Deshmukh

Birla Institute of Technology and
Science, Pilani, Hyderabad Campus
Hyderabad, India
