import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from recovery_registry_cache import (
    PACKAGE, cache_ref, validate_ref, verified_archive, restore, spec_for, failure_class, publish,
)


class RegistryCacheContract(unittest.TestCase):
    def setUp(self):
        self.spec = spec_for("postgres")

    def test_only_expected_package_and_key(self):
        self.assertEqual(validate_ref(cache_ref(self.spec), self.spec), cache_ref(self.spec))
        ref = PACKAGE + "@" + self.spec["manifest"]
        self.assertEqual(validate_ref(ref, self.spec), ref)
        for other in [PACKAGE + ":latest", "ghcr.io/elsewhere@"+self.spec["manifest"], PACKAGE+"@sha256:bad"]:
            with self.assertRaises(ValueError):
                validate_ref(other, self.spec)

    def test_registry_block_reason_sanitized(self):
        for message, expected in [
            ("402 Payment Required", "billing"), ("denied: unauthorized", "authorization"),
            ("manifest unknown", "missing"), ("429 too many requests", "rate_limit"),
            ("TLS handshake timeout", "transport"),
            ("arbitrary credential-like input", "docker_command_failed"),
        ]:
            self.assertEqual(failure_class(subprocess.CalledProcessError(1, ["docker"], stderr=message)), expected)

    @patch("recovery_registry_cache.acquire")
    @patch("recovery_registry_cache.restore", side_effect=subprocess.CalledProcessError(1, ["docker"], stderr="402 Payment Required"))
    def test_no_write_attempt_after_registry_billing_restriction(self, restore_mock, acquire_mock):
        with self.assertRaisesRegex(RuntimeError, "billing restriction"):
            publish(self.spec)
        acquire_mock.assert_not_called()

    @patch("recovery_registry_cache.normalize_archive", side_effect=ValueError("bad layer"))
    @patch("recovery_registry_cache.run")
    def test_bad_archive_never_loaded(self, run, normalize):
        with self.assertRaises(ValueError):
            restore(cache_ref(self.spec), self.spec)
        self.assertEqual([x.args[0] for x in run.call_args_list], ["pull", "save"])
        normalize.assert_called_once()

    @patch("recovery_registry_cache.observed", return_value="sha256:"+"a"*64)
    @patch("recovery_registry_cache.normalize_archive")
    @patch("recovery_registry_cache.run")
    def test_verify_then_load(self, run, normalize, observed):
        result = restore(cache_ref(self.spec), self.spec)
        self.assertEqual(result, "sha256:"+"a"*64)
        self.assertEqual([x.args[0] for x in run.call_args_list], ["pull", "save", "load"])
        normalize.assert_called_once()

if __name__ == "__main__":
    unittest.main()
