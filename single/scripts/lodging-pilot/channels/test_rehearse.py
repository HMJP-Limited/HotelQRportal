import json
import unittest
from pathlib import Path

from rehearse import simulate


class AgreementTests(unittest.TestCase):
    def setUp(self):
        self.cfg = json.loads(Path(__file__).with_name("sample.json").read_text())
        self.first, _, self.second, _, self.move, self.cancel, self.stale = self.cfg["events"]

    def play(self, *events):
        self.cfg["events"] = list(events)
        return simulate(self.cfg)["outcomes"]

    def test_fixture(self):
        self.assertEqual(simulate(self.cfg), {
            "outcomes": ["create", "duplicate", "no-capacity", "review-revision",
                         "amend", "cancel", "stop-sale"],
            "active": 0, "live_writes": False,
        })

    def test_conflicting_id(self):
        self.assertEqual(self.play(self.first, dict(self.first, booking="X2"))[-1], "conflict")

    def test_occupied_last_night(self):
        self.assertEqual(self.play(self.first, self.second)[-1], "no-capacity")

    def test_departure_available(self):
        later = dict(self.second, arrival=self.first["departure"])
        self.assertEqual(self.play(self.first, later), ["create", "create"])

    def test_failed_move_preserves_original(self):
        later = dict(self.second, arrival=self.first["departure"])
        third = dict(self.first, booking="X3", id="E7")
        self.assertEqual(self.play(self.first, later, self.move, third),
                         ["create", "create", "no-capacity", "no-capacity"])

    def test_stop_latches(self):
        self.assertEqual(self.play(self.stale, self.first), ["stop-sale", "stop-sale"])

    def test_cancel_frees_only_once(self):
        cancel = dict(self.cancel, revision=2)
        self.assertEqual(self.play(self.first, cancel, cancel, self.second),
                         ["create", "cancel", "duplicate", "create"])

    def test_prior_revision_rejected(self):
        self.assertEqual(self.play(self.first, self.move, dict(self.move, id="E9"))[-1],
                         "review-revision")

    def test_cancel_absent(self):
        self.assertEqual(self.play(dict(self.cancel, revision=1)), ["review-state"])

    def test_no_live_or_bad_limits(self):
        for field, value in [("environment", "live"), ("units", True), ("protected", 3),
                             ("protected", -1), ("max_age_seconds", 0), ("secret", "x")]:
            with self.assertRaises(ValueError):
                simulate(dict(self.cfg, **{field: value}))

    def test_no_empty_mapping(self):
        self.cfg["mapping"]["rate"] = ""
        with self.assertRaises(ValueError):
            simulate(self.cfg)

    def test_bad_event(self):
        for bad in [dict(arrival="2030-01-05"), dict(guest="x"), dict(age_seconds=-1),
                    dict(action="refund"), dict(revision=True)]:
            with self.assertRaises(ValueError):
                self.play(dict(self.first, **bad))
