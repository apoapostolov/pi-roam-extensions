#!/usr/bin/env python3
"""Check the root README's What's new block against the release rule.

Fails when the block holds two entries for one extension, an entry with no tag,
an entry whose release tag is older than seven days, or an entry longer than
five README lines.
"""
from __future__ import annotations

import re
import subprocess
import sys
import textwrap
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SECTION = "## What's new"
ENTRY = re.compile(r"^\*\*(.+?) (\d+\.\d+\.\d+)\*\*", re.MULTILINE)
# Wrapped at the width of GitHub's README column: an entry may take at most five lines.
README_LINE_CHARS = 96
MAX_ENTRY_LINES = 5


def entries(body: str) -> list[str]:
    """The section's entry paragraphs, in order."""
    body = body.removeprefix(SECTION).lstrip("\n")
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip()]
    return [p for p in paragraphs if ENTRY.match(p)]


def entry_lines(paragraph: str) -> int:
    """How many README lines the entry wraps to (its own newlines ignored)."""
    return len(textwrap.wrap(" ".join(paragraph.split()), width=README_LINE_CHARS))


def section(text: str) -> str:
    start = text.index(SECTION)
    end = text.index("\n## ", start + 1)
    return text[start:end]


def tag_dates() -> dict[str, date]:
    lines = subprocess.run(
        [
            "git",
            "for-each-ref",
            "--format=%(refname:short) %(creatordate:unix)",
            "refs/tags",
        ],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    tags = {}
    for line in lines:
        name, _, epoch = line.rpartition(" ")
        try:
            tags[name] = datetime.fromtimestamp(int(epoch), timezone.utc).date()
        except (ValueError, OSError, OverflowError):
            continue
    return tags


def key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def main() -> int:
    body = section((ROOT / "README.md").read_text(encoding="utf-8"))
    tags = tag_dates()
    today = datetime.now(timezone.utc).date()
    problems: list[str] = []
    seen: dict[str, str] = {}

    for paragraph in entries(body):
        name, version = ENTRY.match(paragraph).groups()
        k = key(name)
        if k in seen:
            problems.append(f"duplicate extension: {name} ({seen[k]} and {version})")
            continue
        seen[k] = version
        lines = entry_lines(paragraph)
        if lines > MAX_ENTRY_LINES:
            problems.append(
                f"{name} {version} is {lines} lines at README width "
                f"({MAX_ENTRY_LINES} max)"
            )
        matches = [
            tag
            for tag in tags
            if tag.endswith(f"-v{version}") and key(tag.rsplit("-v", 1)[0]) == k
        ]
        if not matches:
            problems.append(f"no tag for {name} {version}")
            continue
        newest = max(matches, key=lambda tag: tags[tag])
        age = (today - tags[newest]).days
        if age > 7:
            problems.append(
                f"{name} {version} released {age} days ago "
                f"(tag {newest}, {tags[newest]})"
            )

    if problems:
        print("What's new: FAIL")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    longest = max((entry_lines(p) for p in entries(body)), default=0)
    print(
        f"What's new: OK ({len(seen)} entries, within 7 days, "
        f"longest entry {longest} lines)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
