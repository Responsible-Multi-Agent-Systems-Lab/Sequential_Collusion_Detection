"""The coefficient-of-variation (CV) bid screen applied to one tender at a time.

This is a published screen from the bid-rigging screening literature, kept in the toolkit as a
credited baseline. It is NOT one of our detectors and is not claimed as new: tenders whose bids
sit unusually close together (low CV) score as suspicious. The direction is fixed, not fitted;
the simulated fit of ``pub:variance_screen`` also finds low CV suspicious. No label is used.
"""

import warnings

import numpy as np

from bidrig.features import tender_screens
from bidrig.realeval import percentile


def cv_screen_scores(bids: np.ndarray) -> np.ndarray:
    """Score each tender (rows of ``bids``, NaN = no bid); higher means more suspicious.

    Score = minus the within-dataset percentile of the tender's CV of bids. A tender with fewer
    than three bids has no CV and takes the median score.
    """
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        cv = percentile(tender_screens(bids)["cv"])
    return -np.where(np.isfinite(cv), cv, np.nanmedian(cv))
