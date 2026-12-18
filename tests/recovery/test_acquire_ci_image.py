import gzip
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import acquire_ci_image as image


class ImageArchiveContract(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.raw = Path(self.work.name) / "input.tar"
        self.safe = Path(self.work.name) / "output.tar"
        self.layer = b"fixture layer payload"
        self.cfg = json.dumps({"os": "linux", "architecture": "amd64",
                               "rootfs": {"type": "layers", "diff_ids": [image.digest(self.layer)]}}).encode()
        self.spec = {"config": image.digest(self.cfg), "platform": "linux/amd64",
                     "sources": ["primary", "mirror"]}

    def write(self, *, config=None, layer=None, entries=None, extras=()):
        with tarfile.open(self.raw, "w") as tar:
            image.add_bytes(tar, "config", self.cfg if config is None else config)
            image.add_bytes(tar, "layer", self.layer if layer is None else layer)
            image.add_bytes(tar, "manifest.json", json.dumps(entries if entries is not None else [
                {"Config": "config", "Layers": ["layer"], "RepoTags": ["untrusted:tag"]}]).encode())
            for name, data in extras:
                image.add_bytes(tar, name, data)

    def test_normalizes_raw_and_compressed_layers(self):
        for blob in (self.layer, gzip.compress(self.layer)):
            self.write(layer=blob, extras=(("index.json", b"untrusted index"),))
            image.normalize_archive(self.raw, self.safe, self.spec)
            with tarfile.open(self.safe) as tar:
                self.assertEqual(tar.getnames(), ["config.json", "layer-0.tar", "manifest.json"])
                self.assertEqual(tar.extractfile("layer-0.tar").read(), self.layer)
                manifest = json.load(tar.extractfile("manifest.json"))
                self.assertEqual(manifest[0]["RepoTags"], ["localhost/hv-recovery-cache:" + self.spec["config"][7:]])

    def test_config_tampering(self):
        self.write(config=self.cfg + b" ")
        with self.assertRaisesRegex(ValueError, "config digest"):
            image.normalize_archive(self.raw, self.safe, self.spec)

    def test_layer_tampering(self):
        self.write(layer=b"tampered")
        with self.assertRaisesRegex(ValueError, "layer 0 digest"):
            image.normalize_archive(self.raw, self.safe, self.spec)

    def test_multiple_images_rejected(self):
        self.write(entries=[{}, {}])
        with self.assertRaisesRegex(ValueError, "exactly one"):
            image.normalize_archive(self.raw, self.safe, self.spec)

    def test_path_and_duplicate_records_rejected(self):
        for name in ("../escape", "/absolute", "config"):
            self.write(extras=((name, b"bad"),))
            with self.assertRaisesRegex(ValueError, "unsafe archive member"):
                image.normalize_archive(self.raw, self.safe, self.spec)

    def test_untrusted_links_rejected(self):
        self.write()
        with tarfile.open(self.raw, "a") as tar:
            link = tarfile.TarInfo("bad")
            link.type = tarfile.SYMTYPE
            link.linkname = "/etc/passwd"
            tar.addfile(link)
        with self.assertRaisesRegex(ValueError, "unsafe archive member"):
            image.normalize_archive(self.raw, self.safe, self.spec)

    def test_both_docker_image_stores(self):
        manifest = image.digest(b"manifest")
        index = image.digest(b"index")
        spec = dict(self.spec, manifest=manifest, canonical="primary@" + index)
        for identity in (spec["config"], manifest, index):
            with patch.object(image, "observed", return_value=identity):
                self.assertEqual(image.installed(spec, "primary"), identity)
        with patch.object(image, "observed", return_value=image.digest(b"unknown")):
            self.assertIsNone(image.installed(spec, "primary"))

    def test_primary_failure_alternate_success(self):
        with patch.dict(os.environ, {"HV_CI_IMAGE_CACHE_DIR": ""}), \
                patch.object(image, "local_identity", return_value=None), \
                patch.object(image, "installed", return_value=self.spec["config"]), \
                patch.object(image, "run", side_effect=[subprocess.CalledProcessError(1, "docker"), ""]) as run:
            self.assertEqual(image.acquire("fixture", self.spec), self.spec["config"])
            self.assertEqual([call.args[-1] for call in run.call_args_list], ["primary", "mirror"])

    def test_wrong_identity_never_accepted(self):
        with patch.dict(os.environ, {"HV_CI_IMAGE_CACHE_DIR": ""}), \
                patch.object(image, "local_identity", return_value=None), patch.object(image, "installed", return_value=None), \
                patch.object(image, "run", return_value=""), patch.object(image.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "sources unavailable"):
                image.acquire("fixture", self.spec)

    def test_offline_refuses_registry(self):
        with patch.dict(os.environ, {"HV_CI_IMAGE_CACHE_DIR": ""}), \
                patch.object(image, "local_identity", return_value=None), patch.object(image, "installed", return_value=None), patch.object(image, "run") as run:
            with self.assertRaisesRegex(RuntimeError, "offline"):
                image.acquire("fixture", self.spec, offline=True)
            run.assert_not_called()

    def test_corrupt_cache_never_loaded(self):
        cache = Path(self.work.name) / "fixture.tar"
        self.write(layer=b"tampered")
        self.raw.rename(cache)
        with patch.dict(os.environ, {"HV_CI_IMAGE_CACHE_DIR": self.work.name}), \
                patch.object(image, "local_identity", return_value=None), patch.object(image, "installed", return_value=None), patch.object(image, "run") as run:
            with self.assertRaisesRegex(RuntimeError, "offline"):
                image.acquire("fixture", self.spec, offline=True)
            run.assert_not_called()
            self.assertFalse(cache.exists())

    def test_valid_cache_loads_only_normalized_records(self):
        self.write()
        self.raw.rename(Path(self.work.name) / "fixture.tar")
        def load(*args, **kwargs):
            self.assertEqual(args[:2], ("load", "--input"))
            with tarfile.open(args[2]) as tar:
                self.assertEqual(tar.getnames(), ["config.json", "layer-0.tar", "manifest.json"])
        with patch.dict(os.environ, {"HV_CI_IMAGE_CACHE_DIR": self.work.name}), \
                patch.object(image, "local_identity", return_value=None), \
                patch.object(image, "observed", return_value=self.spec["config"]), patch.object(image, "run", side_effect=load):
            self.assertEqual(image.acquire("fixture", self.spec, offline=True), self.spec["config"])


if __name__ == "__main__":
    unittest.main()
