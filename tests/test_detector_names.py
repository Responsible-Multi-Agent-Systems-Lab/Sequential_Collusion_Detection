"""Our detectors' formal names, and the translation of records written under the old ones."""

from bidrig.detectors import REGISTRY, make
from bidrig.detectors.names import LEGACY_NAMES, TITLES, current, from_record


def test_every_formal_name_has_a_title_and_old_names_still_resolve():
    assert list(TITLES) == list(LEGACY_NAMES.values())
    for old, new in LEGACY_NAMES.items():
        assert make(old).name == make(new).name
        assert old not in REGISTRY


def test_record_keys_and_names_are_translated_and_nothing_else_is():
    assert current("full_gbm|pooled") == "full_signal_boosting|pooled"
    assert current("full_gbm::auc[cover]") == "full_signal_boosting::auc[cover]"
    assert current("real_full_gbm") == "real_full_gbm"  # a different model, trained on real tenders
    record = {"previous": 1, "alarmed": ["stat_auc", "pub:benford"], "note": "the previous run"}
    assert from_record(record) == {
        "single_null_boosting": 1,
        "alarmed": ["logistic_dependence", "pub:benford"],
        "note": "the previous run",
    }
