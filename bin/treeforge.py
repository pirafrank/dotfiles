#!/usr/bin/env python3
"""treeforge: turn a plain-text directory tree into real directories and files.

The input may be a saved file or stdin. Only empty files are created; existing
files and directories are left untouched, and unsafe paths are rejected before
anything is written.
"""

from __future__ import annotations

import argparse
import os
import re
import stat
import sys
from pathlib import Path

MAX_INPUT_BYTES = 1_000_000
MAX_ENTRIES = 10_000
MAX_DEPTH = 64

CONNECTOR_RE = re.compile(r"(?:(?:\u251c|\u2514)\u2500+|(?:\||`|\+)-+) *")
PREFIX_BAR_RE = re.compile(r"[\u2502|] *")
PREFIX_SPACE_RE = re.compile(r" {4}")

# Rejected everywhere so the same input creates the same tree on every platform.
INVALID_NAME_CHARS = set('/\\<>:"|?*')
WINDOWS_RESERVED = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


class ForgeError(Exception):
    def __init__(self, message: str, line: int | None = None, detail: str | None = None):
        super().__init__(message)
        self.message = message
        self.line = line
        self.detail = detail


class Node:
    __slots__ = ("name", "explicit_dir", "kind", "line", "children")

    def __init__(self, name: str, explicit_dir: bool, line: int):
        self.name = name
        self.explicit_dir = explicit_dir
        self.kind: str | None = None  # "dir" or "file"
        self.line = line
        self.children: list[Node] = []


def validate_name(name: str, line: int) -> None:
    if not name or name in (".", ".."):
        raise ForgeError(f"invalid path component {name!r}", line)
    for ch in name:
        if ch in INVALID_NAME_CHARS or ord(ch) < 0x20 or ord(ch) == 0x7F:
            raise ForgeError(f"invalid character {ch!r} in path component {name!r}", line)
    if name.endswith((" ", ".")):
        raise ForgeError(f"path component {name!r} may not end with a space or dot", line)
    stem = name.split(".", 1)[0].upper()
    if stem in WINDOWS_RESERVED:
        raise ForgeError(f"path component {name!r} is a reserved name on Windows", line)


def _parse_prefix(s: str) -> tuple[int, int, bool]:
    """Return (prefix_depth, offset_after_prefix, has_connector)."""
    i = 0
    depth = 0
    n = len(s)
    while i < n:
        m = CONNECTOR_RE.match(s, i)
        if m:
            return depth, m.end(), True
        m = PREFIX_BAR_RE.match(s, i) or PREFIX_SPACE_RE.match(s, i)
        if not m:
            break
        i = m.end()
        depth += 1
    return depth, i, False


def parse_tree(text: str) -> list[Node]:
    if "\x00" in text:
        raise ForgeError("input contains a NUL character")
    raw_lines = text.splitlines()

    # Strip one surrounding Markdown code fence if present.
    first = next((i for i, line in enumerate(raw_lines) if line.strip()), None)
    if first is not None and raw_lines[first].lstrip().startswith("```"):
        last = max((i for i, line in enumerate(raw_lines) if line.strip()), default=first)
        if last > first and raw_lines[last].strip().startswith("```"):
            raw_lines = raw_lines[first + 1 : last]

    tops: list[Node] = []
    stack: dict[int, Node] = {}
    entry_count = 0

    for lineno, raw in enumerate(raw_lines, 1):
        if not raw.strip():
            continue
        if "\t" in raw[: len(raw) - len(raw.lstrip())]:
            raise ForgeError("tabs are not supported for tree indentation", lineno)
        if entry_count >= MAX_ENTRIES:
            raise ForgeError(f"input exceeds maximum of {MAX_ENTRIES} entries", lineno)

        stripped = raw.rstrip()
        leading = len(stripped) - len(stripped.lstrip(" "))
        if leading % 4 != 0:
            raise ForgeError(
                "invalid indentation",
                lineno,
                "indentation before a tree entry must be a multiple of four spaces",
            )
        prefix_depth, pos, has_connector = _parse_prefix(stripped)
        if not has_connector and CONNECTOR_RE.match(stripped[leading:]):
            raise ForgeError(
                "invalid indentation before tree connector",
                lineno,
                "indentation before a tree connector must be a multiple of four spaces",
            )
        entry_depth = prefix_depth + 1 if has_connector else prefix_depth

        tail = stripped[pos:]
        if has_connector and not tail.strip():
            raise ForgeError("missing entry name after tree connector", lineno)
        name = tail.strip()
        if not name:
            raise ForgeError("empty entry name", lineno)
        if entry_depth > MAX_DEPTH:
            raise ForgeError(f"tree nesting exceeds maximum depth of {MAX_DEPTH}", lineno)

        explicit_dir = name.endswith("/")
        if explicit_dir:
            name = name.rstrip("/")
        validate_name(name, lineno)

        node = Node(name, explicit_dir, lineno)
        entry_count += 1

        if entry_depth == 0:
            parent_children = tops
        else:
            parent = stack.get(entry_depth - 1)
            if parent is None:
                expected = max(stack, default=-1) + 1
                raise ForgeError(
                    "unexpected indentation",
                    lineno,
                    f"expected depth: {expected}\nfound depth: {entry_depth}",
                )
            parent_children = parent.children

        for sibling in parent_children:
            if sibling.name == name:
                raise ForgeError(
                    f"duplicate path component {name!r} (first defined at line {sibling.line})",
                    lineno,
                )

        parent_children.append(node)
        for d in [d for d in stack if d >= entry_depth]:
            del stack[d]
        stack[entry_depth] = node

    if not tops:
        raise ForgeError("input contains no tree entries")

    return tops


def infer_kinds(nodes: list[Node], ambiguous: str) -> None:
    for node in nodes:
        if node.children:
            node.kind = "dir"
            infer_kinds(node.children, ambiguous)
        elif node.explicit_dir:
            node.kind = "dir"
        elif ambiguous == "error":
            raise ForgeError(
                f"ambiguous entry {node.name!r}: neither marked as a directory nor has children",
                node.line,
            )
        else:
            node.kind = "file"


def flatten_plan(nodes: list[Node], prefix: tuple[str, ...] = ()) -> list[tuple[Node, tuple[str, ...]]]:
    plan: list[tuple[Node, tuple[str, ...]]] = []
    for node in nodes:
        parts = prefix + (node.name,)
        plan.append((node, parts))
        plan.extend(flatten_plan(node.children, parts))
    return plan


def _existing_action(output: Path, parts: tuple[str, ...], node: Node) -> str:
    """Validate an existing prefix on disk; return 'create' or 'skip'."""
    current = output
    for index, part in enumerate(parts):
        current = current / part
        try:
            st = os.lstat(current)
        except FileNotFoundError:
            return "create"
        if stat.S_ISLNK(st.st_mode):
            raise ForgeError(
                f"refusing to traverse symlink {current}", node.line,
                "symlinks inside the output directory are not allowed",
            )
        is_last = index == len(parts) - 1
        if is_last:
            if node.kind == "dir":
                if not stat.S_ISDIR(st.st_mode):
                    raise ForgeError(
                        f"existing non-directory conflicts with directory {current}", node.line
                    )
            else:
                if not stat.S_ISREG(st.st_mode):
                    raise ForgeError(
                        f"existing non-file conflicts with file {current}", node.line
                    )
            return "skip"
        if not stat.S_ISDIR(st.st_mode):
            raise ForgeError(
                f"existing non-directory {current} conflicts with planned directory", node.line
            )
    return "create"


def preflight(
    output: Path, plan: list[tuple[Node, tuple[str, ...]]]
) -> list[str]:
    if output.exists():
        if not output.is_dir():
            raise ForgeError(f"output path {output} exists and is not a directory")
    else:
        parent = output.parent if output.parent != output else output
        if parent.exists() and not parent.is_dir():
            raise ForgeError(f"cannot create output directory under non-directory {parent}")
    actions: list[str] = []
    for node, parts in plan:
        actions.append(_existing_action(output, parts, node))
    return actions


def _execute_posix(
    output: Path, plan: list[tuple[Node, tuple[str, ...]]], actions: list[str]
) -> tuple[int, int, int, int]:
    if not output.exists():
        os.makedirs(output, exist_ok=True)
    root_fd = os.open(output, os.O_RDONLY | os.O_DIRECTORY)
    dirs_created = files_created = dirs_skipped = files_skipped = 0
    try:
        for (node, parts), action in zip(plan, actions):
            if action == "skip":
                if node.kind == "dir":
                    dirs_skipped += 1
                else:
                    files_skipped += 1
                continue

            fd = os.dup(root_fd)
            try:
                for part in parts[:-1]:
                    nfd = os.open(
                        part,
                        os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                        dir_fd=fd,
                    )
                    os.close(fd)
                    fd = nfd
                name = parts[-1]
                if node.kind == "dir":
                    try:
                        os.mkdir(name, dir_fd=fd)
                        dirs_created += 1
                    except FileExistsError:
                        nfd = os.open(
                            name,
                            os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                            dir_fd=fd,
                        )
                        os.close(nfd)
                        dirs_skipped += 1
                else:
                    try:
                        f = os.open(
                            name,
                            os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                            0o666,
                            dir_fd=fd,
                        )
                        os.close(f)
                        files_created += 1
                    except FileExistsError:
                        st = os.stat(name, dir_fd=fd, follow_symlinks=False)
                        if not stat.S_ISREG(st.st_mode):
                            raise ForgeError(
                                f"existing path {name!r} conflicts with file", node.line
                            )
                        files_skipped += 1
            finally:
                os.close(fd)
    finally:
        os.close(root_fd)
    return dirs_created, files_created, dirs_skipped, files_skipped


def _execute_fallback(
    output: Path, plan: list[tuple[Node, tuple[str, ...]]], actions: list[str]
) -> tuple[int, int, int, int]:
    output.mkdir(parents=True, exist_ok=True)
    dirs_created = files_created = dirs_skipped = files_skipped = 0
    for (node, parts), action in zip(plan, actions):
        target = output.joinpath(*parts)
        if action == "skip":
            if node.kind == "dir":
                dirs_skipped += 1
            else:
                files_skipped += 1
            continue
        if node.kind == "dir":
            try:
                target.mkdir()
                dirs_created += 1
            except FileExistsError:
                if target.is_symlink() or not target.is_dir():
                    raise ForgeError(f"conflict at {target}", node.line)
                dirs_skipped += 1
        else:
            try:
                with open(target, "xb"):
                    pass
                files_created += 1
            except FileExistsError:
                if target.is_symlink() or not target.is_file():
                    raise ForgeError(f"conflict at {target}", node.line)
                files_skipped += 1
    return dirs_created, files_created, dirs_skipped, files_skipped


def _plural(count: int, singular: str, plural: str | None = None) -> str:
    if count == 1:
        return singular
    return plural if plural is not None else singular + "s"


def render_error(err: ForgeError, lines: list[str]) -> str:
    out = [f"error: {err.message}"]
    if err.line is not None:
        out.append("")
        width = len(str(err.line))
        start = max(1, err.line - 2)
        end = min(len(lines), err.line + 1)
        for no in range(start, end + 1):
            marker = ">" if no == err.line else " "
            out.append(f"{marker} {no:>{width}} \u2502 {lines[no - 1]}")
        if err.detail:
            out.append("  " + " " * (width + 4) + "\u2502 " + err.detail.replace("\n", "\n  " + " " * (width + 4) + "\u2502 "))
    elif err.detail:
        out.append("")
        out.append(err.detail)
    return "\n".join(out)


def read_input(path: str | None) -> str:
    if path is None or path == "-":
        if sys.stdin.isatty():
            print("paste tree structure, then press Ctrl+D", file=sys.stderr)
        data = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    else:
        with open(path, "rb") as handle:
            data = handle.read(MAX_INPUT_BYTES + 1)
    if len(data) > MAX_INPUT_BYTES:
        raise ForgeError(f"input exceeds maximum size of {MAX_INPUT_BYTES} bytes")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ForgeError(f"input is not valid UTF-8: {exc}") from exc


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="treeforge",
        description="Create directories and empty files from a plain-text tree.",
    )
    parser.add_argument("input", nargs="?", help="tree file to read (default: stdin)")
    parser.add_argument(
        "-o", "--output", default=".", help="directory to create the tree in (default: .)"
    )
    parser.add_argument(
        "-n", "--dry-run", action="store_true", help="show planned operations without creating"
    )
    parser.add_argument(
        "--ambiguous",
        choices=("file", "error"),
        default="file",
        help="how to treat leaves not marked as directories (default: file)",
    )
    parser.add_argument("--version", action="version", version="treeforge 0.1.0")
    args = parser.parse_args(argv)

    text = ""
    lines: list[str] = []
    try:
        text = read_input(args.input)
        lines = text.splitlines()
        tops = parse_tree(text)
        infer_kinds(tops, args.ambiguous)
        plan = flatten_plan(tops)
        output = Path(args.output).expanduser()
        actions = preflight(output, plan)
    except ForgeError as err:
        print(render_error(err, lines), file=sys.stderr)
        return 1
    except OSError as err:
        print(f"error: {err}", file=sys.stderr)
        return 1

    for top in tops:
        suffix = "/" if top.kind == "dir" else ""
        print(f"{top.name}{suffix}")
    print()

    if args.dry_run:
        for (node, parts), action in zip(plan, actions):
            if action != "create":
                continue
            verb = "mkdir" if node.kind == "dir" else "create"
            print(f"{verb} {'/'.join(parts)}")
        dirs = sum(1 for (n, _), a in zip(plan, actions) if n.kind == "dir" and a == "create")
        files = sum(1 for (n, _), a in zip(plan, actions) if n.kind == "file" and a == "create")
        skipped = actions.count("skip")
        print(
            f"{dirs} {_plural(dirs, 'directory', 'directories')} and "
            f"{files} empty {_plural(files, 'file')} would be created"
            + (f" ({skipped} already exist)" if skipped else "")
        )
        return 0

    try:
        if os.name == "posix" and hasattr(os, "O_NOFOLLOW"):
            counts = _execute_posix(output, plan, actions)
        else:
            counts = _execute_fallback(output, plan, actions)
    except ForgeError as err:
        print(render_error(err, lines), file=sys.stderr)
        return 1
    except OSError as err:
        print(f"error: {err}", file=sys.stderr)
        return 1

    dirs_created, files_created, dirs_skipped, files_skipped = counts
    print(f"{dirs_created} {_plural(dirs_created, 'directory', 'directories')} created")
    print(f"{files_created} empty {_plural(files_created, 'file')} created")
    skipped = dirs_skipped + files_skipped
    if skipped:
        print(f"{skipped} existing {_plural(skipped, 'entry', 'entries')} left untouched")
    return 0


if __name__ == "__main__":
    sys.exit(main())
