"""Shared read-only policy check. No write token is requested by CI."""
import json
import os
from pathlib import Path
import sys
from urllib.request import Request, urlopen
from urllib.error import URLError

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.github.com/repos/harbourviewcompany-create/harbourview-platform/rulesets"
ACTIONS = 15368


def get(path):
    request = Request(API + path, headers={
        "Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def details(fetch):
    seen = set()
    for page in range(1, 101):
        items = fetch(f"?per_page=100&page={page}")
        require(isinstance(items, list), "invalid ruleset list")
        for item in items:
            key = item["id"]
            require(type(key) is int and key > 0 and key not in seen, "invalid ruleset id")
            seen.add(key)
            detail = fetch(f"/{key}")
            require(detail["id"] == key, "ruleset detail mismatch")
            yield detail
        if len(items) < 100:
            return
    raise ValueError("ruleset pagination limit")


def verify(records):
    expected = [s.strip() for s in (ROOT / "docs/control/REQUIRED_MAIN_STATUS_CHECKS.txt")
                .read_text().splitlines() if s.strip() and not s.lstrip().startswith("#")]
    require(expected and len(expected) == len(set(expected)), "invalid status allowlist")
    matched = 0
    for record in records:
        if record.get("target") != "branch" or record.get("enforcement") != "active":
            continue
        refs = (record.get("conditions") or {}).get("ref_name") or {}
        if not {"refs/heads/main", "main"}.intersection(refs.get("include", [])):
            continue
        require(refs.get("exclude") == [], "cannot verify main scope with exclusions")
        matched += 1
        rules = record["rules"]
        by_type = {r["type"]: r for r in rules}
        for kind in ("pull_request", "required_status_checks", "non_fast_forward", "deletion"):
            require(sum(r["type"] == kind for r in rules) == 1, "missing or duplicate " + kind)
        pr = by_type["pull_request"]["parameters"]
        require(type(pr["required_approving_review_count"]) is int and
                pr["required_approving_review_count"] >= 1, "approval required")
        for flag in ("require_code_owner_review", "dismiss_stale_reviews_on_push",
                     "required_review_thread_resolution"):
            require(pr.get(flag) is True, "missing " + flag)
        policy = by_type["required_status_checks"]["parameters"]
        require(policy.get("strict_required_status_checks_policy") is True, "strict checks required")
        checks = policy["required_status_checks"]
        require(sorted(c["context"] for c in checks) == sorted(expected), "status contexts differ")
        require(all(c.get("integration_id") == ACTIONS for c in checks), "wrong check provider")
        actors = record.get("bypass_actors")
        require(isinstance(actors, list), "bypass actors unavailable to this credential")
        require(all(a.get("actor_type") == "OrganizationAdmin" for a in actors), "unapproved bypass")
    require(matched, "no active explicit main ruleset")


if __name__ == "__main__":
    try:
        verify(details(get))
    except (ValueError, KeyError, TypeError, AttributeError, URLError, OSError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        sys.exit("Ruleset verification failed: " + reason)
