#!/usr/bin/env python3
"""One-image, repository-private GHCR cache. The registry tag is never trusted."""
import argparse
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from acquire_ci_image import (
    SHA, acquire, cache_tag, log, normalize_archive, observed, run, spec_for,
)

PACKAGE = "ghcr.io/harbourviewcompany-create/harbourview-platform/hv002-postgres-cache"
NAME = "postgres"


def cache_ref(spec):
    return PACKAGE + ":config-" + spec["config"][7:]


def validate_ref(ref, spec):
    if ref == cache_ref(spec):
        return ref
    if ref.startswith(PACKAGE + "@") and SHA.fullmatch(ref.split("@", 1)[1]):
        return ref
    raise ValueError("unexpected registry cache reference")


def verified_archive(ref, spec, work):
    """Never run the fetched image; check all bytes against the original lock first."""
    raw, verified = work / "raw.tar", work / "verified.tar"
    run("save", "--output", str(raw), ref, timeout=240)
    normalize_archive(raw, verified, spec)
    return verified


def restore(ref, spec):
    validate_ref(ref, spec)
    run("pull", "--platform", spec["platform"], ref, timeout=180)
    with tempfile.TemporaryDirectory() as work:
        verified = verified_archive(ref, spec, Path(work))
        run("load", "--input", str(verified), timeout=240)
    identity = observed(spec, cache_tag(spec))
    if not identity:
        raise RuntimeError("verified registry cache import failed")
    log(f"REGISTRY_CACHE_VERIFIED config={spec['config']} runtime={identity}")
    return identity


def repo_digest(ref):
    output = run("image", "inspect", "--format", "{{range .RepoDigests}}{{println .}}{{end}}", ref, timeout=15)
    matches = [line for line in output.splitlines()
               if line.startswith(PACKAGE + "@") and SHA.fullmatch(line.split("@", 1)[1])]
    if len(matches) != 1:
        raise RuntimeError("missing or ambiguous immutable cache manifest")
    return matches[0]


def failure_class(error):
    """Classify diagnostic output without logging raw registry responses."""
    if not isinstance(error, subprocess.CalledProcessError):
        return type(error).__name__
    detail = error.stderr or ""
    for kind, pattern in (
        ("billing", r"payment required|\b402\b|billing"),
        ("authorization", r"unauthorized|authentication required|denied|forbidden|\b40[13]\b"),
        ("missing", r"manifest unknown|name unknown|not found|\b404\b"),
        ("rate_limit", r"too many requests|rate limit|\b429\b"),
        ("transport", r"timeout|connection refused|network|TLS|no such host"),
    ):
        if re.search(pattern, detail, re.I):
            return kind
    return "docker_command_failed"


def publish(spec):
    ref = cache_ref(spec)
    # A valid previous package is reused rather than rewritten. A failed
    # restore does not authorize execution of the untrusted tag.
    # Registry authorization and transport failures are reported by CI.
    try:
        restore(ref, spec)
        pinned = repo_digest(ref)
        log("REGISTRY_CACHE_REUSED")
        return pinned
    except subprocess.CalledProcessError as error:
        # Never proceed to a write if the registry itself reports a billing
        # restriction; the Actions-cache service's 402 is separate.
        if failure_class(error) == "billing":
            raise RuntimeError("registry billing restriction") from error
        log("REGISTRY_CACHE_MISS_OR_REJECTED " + failure_class(error))
    except (ValueError, RuntimeError, subprocess.SubprocessError, OSError, KeyError,
            TypeError, AttributeError, EOFError):
        log("REGISTRY_CACHE_MISS_OR_REJECTED")
    source = acquire(NAME, spec, alternate_only=True)
    with tempfile.TemporaryDirectory() as work:
        verified_archive(source, spec, Path(work))
    run("tag", source, ref, timeout=30)
    # Only the lock-verified public fixture is tagged/pushed -- no Docker
    # build context, database, archive from the cluster, or credentials.
    output = run("push", ref, timeout=300)
    found = re.findall(r"digest: (sha256:[0-9a-f]{64})", output)
    if len(set(found)) == 1:
        pinned = PACKAGE + "@" + found[-1]
    else:
        pinned = repo_digest(ref)
    log("REGISTRY_CACHE_PUBLISHED " + pinned)
    return pinned


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["reference", "publish", "restore"])
    parser.add_argument("--ref")
    args = parser.parse_args()
    spec = spec_for(NAME)
    try:
        if args.command == "reference":
            print(cache_ref(spec))
        elif args.command == "publish":
            print(publish(spec))
        else:
            print(restore(args.ref or cache_ref(spec), spec))
    except Exception as error:
        # The error can contain remote messages and private runner paths;
        # never print credentials, raw registry output, or the archive.
        log("REGISTRY_CACHE_BLOCKED " + failure_class(error))
        return 75
    return 0


if __name__ == "__main__":
    sys.exit(main())
