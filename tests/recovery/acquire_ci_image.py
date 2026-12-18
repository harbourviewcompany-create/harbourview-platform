#!/usr/bin/env python3
"""Acquire only reviewed fixture images; cache verification never trusts a receipt."""
import argparse
import contextlib
import fcntl
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile
import tempfile
import time
import zlib

LOCK = Path(__file__).with_name("ci-image-lock.json")
MAX_ARCHIVE = 3 * 1024**3
MAX_JSON = 4 * 1024**2
SHA = re.compile(r"sha256:[0-9a-f]{64}\Z")


def log(message):
    print(f"CI_IMAGE {message}", file=sys.stderr, flush=True)


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def spec_for(name):
    spec = json.loads(LOCK.read_text())[name]
    if (spec["platform"] != "linux/amd64" or not SHA.fullmatch(spec["manifest"])
            or not SHA.fullmatch(spec["config"]) or not spec["sources"]
            or spec["sources"][0] != spec["canonical"]
            or any(not SHA.fullmatch(s.rsplit("@", 1)[-1])
                   or s.rsplit("@", 1)[-1] != spec["canonical"].rsplit("@", 1)[-1]
                   for s in spec["sources"])):
        raise ValueError("invalid image lock")
    return spec


def run(*args, timeout=180):
    return subprocess.run(["docker", *args], text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=timeout, check=True).stdout.strip()


def cache_tag(spec):
    return "localhost/hv-recovery-cache:" + spec["config"][7:]


def observed(spec, ref):
    try:
        value = run("image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}",
                    ref, timeout=15)
        identity, platform = value.split()
        if not SHA.fullmatch(identity) or platform != spec["platform"]:
            log(f"IDENTITY_REJECTED {value}")
            return None
        return identity
    except (ValueError, subprocess.SubprocessError, OSError):
        return None


def installed(spec, ref=None):
    # Legacy graphdriver uses config IDs; the containerd image store can use
    # the OCI target (index or platform manifest) ID. All three are locked.
    allowed = {spec["config"], spec.get("manifest"), spec.get("canonical", "").rsplit("@", 1)[-1]}
    platform_refs = [s.rsplit("@", 1)[0] + "@" + spec["manifest"]
                     for s in spec["sources"]] if spec.get("manifest") else []
    for candidate in ([ref] if ref else [spec["config"], spec.get("manifest"),
                                        *platform_refs, *spec["sources"]]):
        if not candidate:
            continue
        actual = observed(spec, candidate)
        if actual in allowed and actual is not None:
            return actual
        if actual is not None:
            log(f"IDENTITY_REJECTED {actual} expected one of {sorted(x for x in allowed if x)}")
    return None


def local_identity(spec):
    identity = installed(spec)
    if identity:
        return identity
    # A normalized archive loaded by the containerd image store can receive a
    # new manifest ID. Never accept a mutable local tag without proving its
    # exact config and rootfs again. The daemon and runner filesystem are trusted.
    tag = cache_tag(spec)
    identity = observed(spec, tag)
    if identity:
        try:
            with tempfile.TemporaryDirectory() as work:
                raw, safe = Path(work) / "raw.tar", Path(work) / "verified.tar"
                run("save", "--output", str(raw), tag, timeout=240)
                normalize_archive(raw, safe, spec)
                if observed(spec, tag) == identity:
                    return identity
        except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError,
                EOFError, tarfile.TarError, zlib.error, subprocess.SubprocessError):
            log("LOCAL_RECONSTRUCTED_IMAGE_REJECTED")
    return None


def add_bytes(archive, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    archive.addfile(info, io.BytesIO(data))


def normalize_archive(source, destination, spec):
    """Validate config + every uncompressed rootfs DiffID; emit only classic Docker records.

    Raw tar files (including restored GitHub cache data) are never loaded into Docker.
    Reject links, duplicate paths, oversized content, and ambiguous image manifests.
    """
    if source.is_symlink() or not source.is_file() or source.stat().st_size > MAX_ARCHIVE:
        raise ValueError("invalid archive file")
    with tarfile.open(source, "r:") as incoming, tarfile.open(destination, "w:") as outgoing:
        members = {}
        for member in incoming:
            path = PurePosixPath(member.name)
            if (path.is_absolute() or ".." in path.parts or str(path) != member.name.rstrip("/")
                    or member.name in members or not (member.isfile() or member.isdir())
                    or member.size > MAX_ARCHIVE):
                raise ValueError("unsafe archive member")
            members[member.name] = member
            if len(members) > 4096:
                raise ValueError("archive member limit")

        def read(name, limit=MAX_JSON):
            member = members[name]
            if not member.isfile() or member.size > limit:
                raise ValueError("invalid record")
            with incoming.extractfile(member) as stream:
                return stream.read(limit + 1)

        manifest = json.loads(read("manifest.json"))
        if not isinstance(manifest, list) or len(manifest) != 1:
            raise ValueError("expected exactly one image")
        entry = manifest[0]
        config = read(entry["Config"])
        if digest(config) != spec["config"]:
            raise ValueError("image config digest mismatch")
        cfg = json.loads(config)
        if f'{cfg["os"]}/{cfg["architecture"]}' != spec["platform"]:
            raise ValueError("image platform mismatch")
        if cfg["rootfs"]["type"] != "layers":
            raise ValueError("invalid rootfs")
        layers, diffids = entry["Layers"], cfg["rootfs"]["diff_ids"]
        if (not isinstance(layers, list) or not isinstance(diffids, list)
                or len(layers) != len(diffids) or len(layers) > 128
                or any(not SHA.fullmatch(d) for d in diffids)):
            raise ValueError("layer list mismatch")
        add_bytes(outgoing, "config.json", config)
        normalized = []
        total = len(config)
        for i, (layer, expected) in enumerate(zip(layers, diffids)):
            member = members[layer]
            if not member.isfile():
                raise ValueError("invalid layer member")
            with incoming.extractfile(member) as raw, tempfile.TemporaryFile() as plain:
                magic = raw.read(2)
                raw.seek(0)
                with (gzip.GzipFile(fileobj=raw) if magic == b"\x1f\x8b"
                      else contextlib.nullcontext(raw)) as stream:
                    h = hashlib.sha256()
                    size = 0
                    while chunk := stream.read(1024 * 1024):
                        size += len(chunk)
                        if total + size > MAX_ARCHIVE:
                            raise ValueError("uncompressed archive size limit")
                        h.update(chunk)
                        plain.write(chunk)
                    if "sha256:" + h.hexdigest() != expected:
                        raise ValueError(f"layer {i} digest mismatch")
                total += size
                name = f"layer-{i}.tar"
                info = tarfile.TarInfo(name)
                info.size = size
                plain.seek(0)
                outgoing.addfile(info, plain)
                normalized.append(name)
        add_bytes(outgoing, "manifest.json", json.dumps([{
            "Config": "config.json",
            "RepoTags": [cache_tag(spec)],
            "Layers": normalized,
        }]).encode())


def acquire(name, spec, alternate_only=False, offline=False):
    directory = os.environ.get("HV_CI_IMAGE_CACHE_DIR")
    # Alternate-only deliberately cannot be satisfied by a previous local or cache hit.
    if not alternate_only:
        identity = local_identity(spec)
        if identity:
            log(f"{name} verified local {identity}")
            return identity
    with contextlib.ExitStack() as stack:
        cache = None
        if directory:
            folder = Path(directory)
            folder.mkdir(mode=0o700, parents=True, exist_ok=True)
            if folder.is_symlink() or not folder.is_dir():
                raise ValueError("invalid cache directory")
            # Separate processes cannot replace the same archive while it is verified.
            lock = stack.enter_context(open(folder / (name + ".mutex"), "a"))
            fcntl.flock(lock, fcntl.LOCK_EX)
            cache = folder / (name + ".tar")
            if not alternate_only and cache.exists():
                try:
                    with tempfile.TemporaryDirectory() as work:
                        safe = Path(work) / "verified.tar"
                        normalize_archive(cache, safe, spec)
                        run("load", "--input", str(safe), timeout=240)
                    # The sanitized archive was config/layer-verified before
                    # load. Docker may derive a new manifest ID on import.
                    identity = observed(spec, cache_tag(spec))
                    if not identity:
                        raise ValueError("loaded image identity mismatch")
                    log(f"{name} CACHE_VERIFIED config={spec['config']} runtime={identity}")
                    return identity
                except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError, EOFError, tarfile.TarError, zlib.error,
                        subprocess.SubprocessError) as error:
                    log(f"{name} CACHE_REJECTED {type(error).__name__}")
                    cache.unlink(missing_ok=True)
        if offline:
            raise RuntimeError("verified offline image unavailable")
        sources = spec["sources"][1:] if alternate_only else spec["sources"]
        for attempt in range(2):
            for registry_ref in sources:
                # Pull the platform-specific manifest itself, not a multi-platform
                # index, to make the runtime identity independent of the host store.
                source = (registry_ref.rsplit("@", 1)[0] + "@" + spec["manifest"]
                          if spec.get("manifest") else registry_ref)
                try:
                    log(f"{name} PULL {source}")
                    run("pull", "--platform", spec["platform"], source, timeout=120)
                    identity = installed(spec, source)
                    if not identity:
                        raise ValueError("pulled image identity mismatch")
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    log(f"{name} SOURCE_FAILED {type(error).__name__}")
                    continue
                log(f"{name} VERIFIED_SOURCE {source} config={spec['config']} runtime={identity}")
                if cache is not None:
                    try:
                        with tempfile.TemporaryDirectory(dir=folder) as work:
                            raw = Path(work) / "raw.tar"
                            safe = Path(work) / "verified.tar"
                            run("save", "--output", str(raw), source, timeout=240)
                            normalize_archive(raw, safe, spec)
                            os.chmod(safe, 0o600)
                            os.replace(safe, cache)
                        log(f"{name} CACHE_WRITTEN {cache.stat().st_size}")
                    except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError, EOFError, tarfile.TarError, zlib.error,
                            subprocess.SubprocessError) as error:
                        log(f"{name} CACHE_WRITE_SKIPPED {type(error).__name__}")
                return identity
            if attempt == 0:
                time.sleep(2)
        raise RuntimeError("all locked image sources unavailable")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["acquire", "id", "local-id", "canonical"])
    parser.add_argument("image", choices=json.loads(LOCK.read_text()))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--alternate-only", action="store_true")
    mode.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    spec = spec_for(args.image)
    try:
        if args.command == "local-id":
            identity = local_identity(spec)
            if not identity:
                raise RuntimeError("verified local image unavailable")
            print(identity)
        else:
            print(acquire(args.image, spec, args.alternate_only, args.offline)
                  if args.command == "acquire" else spec["config" if args.command == "id" else "canonical"])
    except (RuntimeError, ValueError, OSError) as error:
        log(f"{args.image} ACQUISITION_BLOCKED {error}")
        return 75
    return 0


if __name__ == "__main__":
    sys.exit(main())
