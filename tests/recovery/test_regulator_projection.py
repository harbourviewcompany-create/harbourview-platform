import unittest
from regulator_projection import build


class ProjectionContract(unittest.TestCase):
    def test_read_only_and_aggregate(self):
        sql = build()
        self.assertIn("begin read only;", sql)
        self.assertTrue(sql.endswith("rollback;"))
        self.assertNotRegex(sql.lower(), r"\b(insert|delete|update|merge|alter|create|copy|grant|execute)\b")
        self.assertIn("count(distinct p.jurisdiction_key)", sql)
        self.assertIn("count(distinct a.expires_at)=1", sql)
        self.assertIn("s.raw_html_hash=encode(sha256", sql)

    def test_projection_uses_candidate_inputs_only(self):
        sql = build().split("verified_at) as (\nselect\n")[1].split("select (select count")[0]
        self.assertNotIn("public.", sql)
        for relation in ("candidate_sources", "candidate_registry", "candidate_snapshots", "empty_target"):
            self.assertEqual(sql.count(relation), 1)
        self.assertIn("ss.raw_html_hash = ps.source_snapshot_sha256", sql)
