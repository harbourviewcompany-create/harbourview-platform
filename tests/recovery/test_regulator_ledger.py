"""Compare the two pinned bodies as tokens, never execute hosted SQL."""
import hashlib
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOSTED = "6a8074e82242f196aca4142fcd5bccaba9700676f97d481f0f5897c975b6809a"
TOKEN = re.compile(r"'(?:''|[^'])*'|\w+|<>|::|\S")
ALIAS = re.compile(r"\bas (?=source_registry_id|source_snapshot_id|rn\b|evidence_count|primary_source_count|latest_verified_at)")


def compare(hosted):
    if hashlib.sha256(hosted).hexdigest() != HOSTED:
        raise ValueError("hosted statement fingerprint mismatch")
    local = (ROOT / "supabase/migrations/20260924162000_regulator_evidence_depth_backfill.sql").read_bytes()
    if hashlib.sha1(b"blob %d\0" % len(local) + local).hexdigest() != "286e62cbb63b77b23b9211ad8de53683d15ee0c4":
        raise ValueError("repository migration changed")
    local_sql = re.sub(r"^--.*$", "", local.decode(), flags=re.M)
    normalized, removed = ALIAS.subn("", local_sql)
    tokens = TOKEN.findall(hosted.decode())
    if removed != 6 or len(tokens) != 555 or TOKEN.findall(normalized) != tokens:
        raise ValueError("regulator ledger token mismatch")
    return len(tokens)


class RegulatorLedger(unittest.TestCase):
    def test_changed_body_rejected(self):
        with self.assertRaises(ValueError):
            compare(b"select 1;")


if __name__ == "__main__":
    import sys
    print("HV002_REGULATOR_LEDGER_MATCHED_TOKENS=" + str(compare(sys.stdin.buffer.read())))
