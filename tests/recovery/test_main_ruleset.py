import json
import unittest
from scripts.verify_main_ruleset import ROOT, details, verify


def canonical():
    return json.loads((ROOT / "docs/control/MAIN_RULESET_PAYLOAD.json").read_text())


class MainPolicy(unittest.TestCase):
    def test_detail_and_manifest(self):
        responses = {"?per_page=100&page=1": [{"id": 4}], "/4": dict(canonical(), id=4)}
        verify(details(responses.__getitem__))

    def test_missing_or_inactive(self):
        for rows in ([], [dict(canonical(), enforcement="disabled")], [dict(canonical(), target="tag")]):
            with self.assertRaises(ValueError):
                verify(rows)

    def test_policy_regressions(self):
        for mutate in (
            lambda r: r.pop("bypass_actors"),
            lambda r: r["bypass_actors"].append({"actor_type": "Integration"}),
            lambda r: r["conditions"]["ref_name"]["exclude"].append("refs/heads/main"),
            lambda r: r["rules"][0]["parameters"].update(require_code_owner_review=False),
            lambda r: r["rules"][1]["parameters"]["required_status_checks"][0].update(integration_id=999),
            lambda r: r["rules"][1]["parameters"]["required_status_checks"].pop(),
            lambda r: r["rules"].pop(),
        ):
            record = canonical()
            mutate(record)
            with self.assertRaises(ValueError):
                verify([record])
