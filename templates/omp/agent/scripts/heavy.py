#!/usr/bin/env python3
"""Run a heavy command, such as a build, a test suite, or a browser run, once one of the machine's heavy slots is free.

Usage: heavy.py COMMAND [ARG ...]
       heavy.py 'SHELL COMMAND'    one argument runs through /bin/sh -c, for && and pipes; `sh` on PATH on Windows

Every omp session on this computer shares the slots, so at most OMP_HEAVY_SLOTS heavy commands run at once,
by default a third of the CPU cores and at least 1. A slot is a lock on a file in OMP_HEAVY_DIR, by default
/tmp/omp-heavy-<uid>, or omp-heavy in the temp directory on Windows; the system releases it when this process
ends, however it ends, so no slot goes stale.
A waiter says once on stderr that it is queued and why, and again when it gets a slot. While it waits it also keeps
a wait-<pid> file in OMP_HEAVY_DIR, one JSON object with its command, since when it waits in epoch milliseconds,
why, and whether it runs as foreground, which the dashboard's Resources page lists; it removes the file once it holds
a slot or stops waiting.
Memory narrows the slots too: under memory warn, or while macOS reads back SWAPIN_WARN_RATE pages a second or more
from swap, one runs at a time; under critical or with less than OMP_HEAVY_MIN_FREE_GB (2) available none starts.
OMP_HEAVY_SWAPIN_FILE names a file whose number stands in for that rate, for tests. Vitest gets the cores divided
by the slots plus the reserved one, so all slots together never run more workers than there are cores, and one
worker while memory is not normal.
Memory and load read macOS and Unix figures; Windows has neither, so there only the slots hold a command back.
Load narrows them as well: no slot is taken while the 1-minute load average is above the core count times
OMP_HEAVY_LOAD_FACTOR (1.5). OMP_HEAVY_LOAD_FILE names a file whose number stands in for that load, for tests.
OMP_HEAVY_PRIORITY=foreground marks a command a person waits on: it skips the load wait and may also take one
reserved slot that other callers, such as routines and subagents, never take. When OMP_HEAVY_PRIORITY is unset,
a command whose PI_SESSION_ID a dashboard lists in a focused-<port> file in OMP_HEAVY_DIR, as a session one of
its windows shows, runs as foreground too.
Only one full test suite runs at a time, whatever the slots and the priority: a suite is a bun, vitest, or npm test
command that names no test file or more than SUITE_FILES, or any command with OMP_HEAVY_SUITE=1, as `land` sets for
its checks; OMP_HEAVY_SUITE=0 marks a command as no suite. A suite that waits holds no slot, so smaller runs still start.
On macOS the command runs at background priority, `taskpolicy -b`, so its CPU and disk use yield to the
sessions and the dashboard; OMP_HEAVY_QOS=default runs it at normal priority. A vitest command and one that runs as
foreground run at utility priority, `taskpolicy -c utility`, instead: background priority keeps a command on the
efficiency cores under load, where vitest's findBy and waitFor waits time out and passing tests fail, and where a
C++ build a person waits on took 15 minutes instead of 35 seconds. A git command keeps normal priority, since a throttled
git holding index.lock, a ref lock, or packed-refs.lock stalls other sessions' git, and the commands that run at
a lowered priority get GIT_OPTIONAL_LOCKS=0 so a git status inside a build leaves index.lock alone. A command that
must not run at background priority leaves it even when heavy itself inherited it, as under a background `land`.
When a vitest command fails in at most RERUN_MAX_FILES files, each failed file reruns alone at normal priority,
read from the results cache vitest writes; when every test of every one then runs and passes, the failures came
from load and heavy exits 0, naming them. A skipped test proves nothing, so a file that skips one keeps the failure:
a variable set inside the command, which the rerun does not get, can skip the very test that failed.
A heavy command run inside another, which finds OMP_HEAVY_SLOT set, runs at once in its parent's slot and
priority. Exits with the command's status, 128 plus the signal's number when a signal ended it.
Where the computer has no `timeout` program, as macOS, the command finds one on its PATH, which `heavy.py --timeout` runs.
"""

from __future__ import annotations

import argparse
import ctypes
import glob
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Collection

WINDOWS = sys.platform == "win32"
if WINDOWS:
    import msvcrt
else:
    import fcntl

POLL_SECONDS = 0.5
# Windows locks a byte range, which other processes then cannot read, so a slot's lock sits past the holder line
# that `holders` reads.
LOCK_OFFSET = 1 << 20
# A vitest run failing in more files than this is broken, not loaded, so its files do not rerun alone.
RERUN_MAX_FILES = 5
# A test command naming more files than this loads the machine like the whole suite.
SUITE_FILES = 20
TASKPOLICY = "/usr/sbin/taskpolicy"
# Available memory, as macOS's kern.memorystatus_level percent: under WARN_PERCENT one heavy command runs at a time,
# under CRITICAL_PERCENT or the kernel's critical level none starts, and none starts with less than OMP_HEAVY_MIN_FREE_GB free.
WARN_PERCENT = 20
CRITICAL_PERCENT = 8
# Pages read back from swap a second, at or above which one heavy command runs at a time: the machine is short of
# memory now. Neither the free percent nor the swap in use shows it: on 2026-12-07 memory read 35% free while the
# machine read back about 1,600 pages a second, and macOS adds swap files as it needs them, so the swap in use stays
# near its total long after the shortage ends.
SWAPIN_WARN_RATE = 200
_swapins_seen: tuple[float, int] | None = None


def swapins() -> tuple[float, int] | None:
    """When, and how many pages macOS has read back from swap since it started, from `vm_stat`; None elsewhere."""
    try:
        out = subprocess.run(["vm_stat"], capture_output=True, text=True, timeout=2).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.search(r"Swapins:\s+(\d+)", out)
    return (time.monotonic(), int(found[1])) if found else None


def swapin_rate() -> float | None:
    """Pages read back from swap a second over at least the last second, or the number in OMP_HEAVY_SWAPIN_FILE."""
    global _swapins_seen
    override = os.environ.get("OMP_HEAVY_SWAPIN_FILE")
    if override:
        with open(override) as file:
            return float(file.read())
    first = _swapins_seen or swapins()
    if first is None:
        return None
    time.sleep(max(0.0, first[0] + 1 - time.monotonic()))
    now = swapins()
    if now is None:
        return None
    _swapins_seen = now
    return (now[1] - first[1]) / (now[0] - first[0])


def memory() -> tuple[str, str] | None:
    """The pressure ("normal", "warn", "critical") and why, or None where sysctl cannot say."""
    try:
        out = subprocess.run(
            ["sysctl", "-n", "kern.memorystatus_vm_pressure_level", "kern.memorystatus_level", "hw.memsize"],
            capture_output=True, text=True, timeout=2,
        ).stdout.split()
        kernel, percent, total = int(out[0]), int(out[1]), int(out[2])
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return None
    available = total * percent / 100 / 2**30
    floor = float(os.environ.get("OMP_HEAVY_MIN_FREE_GB") or 2)
    if kernel >= 4 or percent < CRITICAL_PERCENT or available < floor:
        return "critical", f"memory critical, {available:.1f} GB available"
    if percent < WARN_PERCENT:
        return "warn", f"memory warn, {available:.1f} GB available"
    rate = swapin_rate()
    if rate is not None and rate >= SWAPIN_WARN_RATE:
        return "warn", f"swapping, {rate:.0f} pages a second read back from swap"
    return "normal", ""


def memory_slots(slots: int) -> tuple[int, str, str]:
    """How many of the slots memory allows now, why fewer when it does, and the memory pressure."""
    pressure, why = memory() or ("normal", "")
    if pressure == "critical":
        return 0, why, pressure
    if pressure == "warn":
        return min(1, slots), why, pressure
    return slots, "", pressure


def load_ceiling() -> float:
    raw = os.environ.get("OMP_HEAVY_LOAD_FACTOR", "").strip() or "1.5"
    try:
        factor = float(raw)
    except ValueError:
        factor = -1
    if factor <= 0:
        sys.exit(f"heavy: OMP_HEAVY_LOAD_FACTOR must be a number above 0, not {raw!r}")
    return (os.cpu_count() or 1) * factor


def load(override: str | None) -> float | None:
    """The 1-minute load average, or the number in OMP_HEAVY_LOAD_FILE when that is set; None on Windows, which has none."""
    if override:
        with open(override) as file:
            return float(file.read())
    return os.getloadavg()[0] if hasattr(os, "getloadavg") else None


def slot_count() -> int:
    raw = os.environ.get("OMP_HEAVY_SLOTS", "").strip()
    if not raw:
        return max(1, (os.cpu_count() or 1) // 3)
    if not raw.isdigit() or int(raw) < 1:
        sys.exit(f"heavy: OMP_HEAVY_SLOTS must be a whole number of at least 1, not {raw!r}")
    return int(raw)


def holders(directory: str, slots: int) -> str:
    lines = []
    for index in range(slots):
        try:
            with open(os.path.join(directory, f"slot-{index}")) as file:
                holder = file.read().strip()
        except OSError:
            holder = ""
        lines.append(f"  slot {index + 1}: {holder or 'busy'}")
    return "\n".join(lines)


def decide(
    slots: int, busy: Collection[int], allowed: int, reason: str, foreground: bool, load_now: float | None, ceiling: float | None,
) -> tuple[int | None, str]:
    """The slot a heavy command takes now, else why it waits: (index, "") or (None, why).

    `busy` holds the slots found locked, `allowed` how many of the `slots` memory allows and `reason` why fewer.
    A background command waits while `load_now` is above `ceiling`; a foreground one, whose ceiling is None, skips
    that wait and may also take the reserved slot, index `slots`, but only while memory allows a slot."""
    candidates = list(range(allowed))
    if foreground and allowed:
        candidates.append(slots)
    elif candidates and ceiling is not None and load_now is not None and load_now > ceiling:
        candidates = []
        reason = f"load {load_now:.1f} is above {ceiling:g}"
    for index in candidates:
        if index not in busy:
            return index, ""
    return None, f"{reason}: {len(candidates)} of {slots} heavy slots open" if reason else f"all {slots} heavy slots are busy"


def try_lock(fd: int) -> bool:
    """Takes the slot `fd` holds without waiting; whether it got it."""
    try:
        if WINDOWS:
            os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        else:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def unlock(fd: int) -> None:
    if WINDOWS:
        os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
    else:
        fcntl.flock(fd, fcntl.LOCK_UN)


def is_suite(label: str) -> bool:
    """Whether the command runs a full test suite: OMP_HEAVY_SUITE says so, else one of its commands is a test runner
    that names no test file, or more than SUITE_FILES."""
    said = os.environ.get("OMP_HEAVY_SUITE", "").strip()
    if said:
        return said != "0"
    for part in re.split(r"&&|\|\||[;|\n]", label):
        runner = re.search(r"(?:^|\s)(?:bun (?:run )?test|(?:npm|pnpm|yarn) (?:run )?test|(?:\S*/)?vitest(?: run)?)(?=\s|$)(.*)", part)
        if not runner or re.search(r"\s(?:-t|--test-name-pattern|--testNamePattern|--changed|--help|--version)(?=[\s=]|$)", runner[1]):
            continue
        # A word that is no flag, no flag's number, and no redirection names a file, a folder, or a filter.
        files = [word for word in runner[1].split() if not re.match(r"-|\d*[<>&]|\d+$", word)]
        if not files or len(files) > SUITE_FILES:
            return True
    return False


def acquire(directory: str, slots: int, label: str, foreground: bool, suite: bool = False) -> tuple[int, int, str]:
    """Locks the first free slot `decide` lets it take, polling until there is one; returns its index, the descriptor
    that holds it, and the memory pressure it read last. A `suite` takes a slot only together with the lock that one
    full test suite holds at a time, whose descriptor stays open until this process ends."""
    os.makedirs(directory, exist_ok=True)
    # os.open descriptors are not inherited by the command, so only this process holds the slot.
    flags = os.O_RDWR | os.O_CREAT | getattr(os, "O_BINARY", 0)
    fds = [os.open(os.path.join(directory, f"slot-{index}"), flags, 0o644) for index in range(slots + 1)]
    suite_fd = os.open(os.path.join(directory, "suite"), flags, 0o644) if suite else None
    sweep_waits(directory)
    ceiling = None if foreground else load_ceiling()
    load_file = os.environ.get("OMP_HEAVY_LOAD_FILE")
    queued_at = None
    since = 0
    wait_file = os.path.join(directory, f"wait-{os.getpid()}")
    written = None
    try:
        while True:
            allowed, reason, pressure = memory_slots(slots)
            load_now = load(load_file) if ceiling is not None and allowed else None
            busy: set[int] = set()
            turn = suite_fd is None or try_lock(suite_fd)
            if not turn:
                why = "another full test suite runs"
            while turn:
                index, why = decide(slots, busy, allowed, reason, foreground, load_now, ceiling)
                if index is None:
                    break
                fd = fds[index]
                if not try_lock(fd):
                    busy.add(index)
                    continue
                for other in fds:
                    if other != fd:
                        os.close(other)
                os.ftruncate(fd, 0)
                os.lseek(fd, 0, os.SEEK_SET)
                os.write(fd, f"pid {os.getpid()}: {label}\n".encode())
                if queued_at is not None:
                    waited = round(time.monotonic() - queued_at)
                    print(f"heavy: got slot {index + 1} after {waited}s, running {label}", file=sys.stderr, flush=True)
                return index, fd, pressure
            # A suite that waits for a slot leaves the turn to one that can start now, such as a landing.
            if turn and suite_fd is not None:
                unlock(suite_fd)
            if queued_at is None:
                queued_at = time.monotonic()
                since = round(time.time() * 1000)
                print(
                    f"heavy: queued, {why}; {label} starts when one frees:\n{holders(directory, slots)}",
                    file=sys.stderr,
                    flush=True,
                )
            if why != written:
                with open(f"{wait_file}.tmp", "w", encoding="utf-8") as file:
                    json.dump({"label": label, "since": since, "why": why, "foreground": foreground}, file)
                os.replace(f"{wait_file}.tmp", wait_file)
                written = why
            time.sleep(POLL_SECONDS)
    finally:
        if written is not None:
            try:
                os.unlink(wait_file)
            except OSError:
                pass


def alive(pid: int) -> bool:
    """Whether process `pid` runs. On Windows `os.kill(pid, 0)` would send it Ctrl-C, so this asks the kernel instead."""
    if WINDOWS:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        # A handle is pointer-sized; ctypes' default int would cut it on 64-bit Windows.
        kernel32.OpenProcess.restype = ctypes.c_void_p
        kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        handle = kernel32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return ctypes.get_last_error() == 5  # ERROR_ACCESS_DENIED: it runs under another account
        try:
            return kernel32.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT: not ended yet
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    return True


def sweep_waits(directory: str) -> None:
    """Removes the wait files of waiters that ended without removing theirs, as a kill leaves them."""
    for path in glob.glob(os.path.join(directory, "wait-*")):
        pid = os.path.basename(path)[len("wait-"):].removesuffix(".tmp")
        if not pid.isdigit() or alive(int(pid)):
            continue
        try:
            os.unlink(path)
        except OSError:
            pass


def is_foreground(directory: str) -> bool:
    """Whether a person waits on the command: OMP_HEAVY_PRIORITY says so, else a dashboard window shows its session."""
    priority = os.environ.get("OMP_HEAVY_PRIORITY", "").strip()
    return priority == "foreground" if priority else focused(directory)


def focused(directory: str) -> bool:
    """Whether a dashboard window shows this command's session, which that dashboard lists in a focused-<port> file."""
    session = os.environ.get("PI_SESSION_ID", "").strip()
    if not session:
        return False
    try:
        names = os.listdir(directory)
    except OSError:
        return False
    for name in names:
        if not name.startswith("focused-"):
            continue
        try:
            with open(os.path.join(directory, name), encoding="utf-8") as file:
                if session in file.read().split():
                    return True
        except OSError:
            continue
    return False


def is_git(args: list[str]) -> bool:
    try:
        first = shlex.split(args[0])[0] if len(args) == 1 else args[0]
    except (ValueError, IndexError):
        return False
    return os.path.basename(first) == "git"


def is_vitest(label: str) -> bool:
    """Whether the command runs vitest: a word `vitest`, or a path ending in it, not a path that merely contains it."""
    return re.search(r"(^|[\s/])vitest(\s|$)", label) is not None


def lowered_priority(args: list[str], label: str, foreground: bool) -> list[str]:
    """The taskpolicy flags that lower the command's macOS priority, none when it keeps normal priority."""
    if sys.platform != "darwin" or os.environ.get("OMP_HEAVY_QOS") == "default" or not os.access(TASKPOLICY, os.X_OK) or is_git(args):
        return []
    return ["-c", "utility"] if foreground or is_vitest(label) else ["-b"]


def failed_vitest_files(since: float) -> list[tuple[str, str]]:
    """(project root, file) for each test file that a vitest run started after `since` failed, read from the results
    cache vitest writes under node_modules/.vite/vitest, in the working directory or one directory down."""
    failed = []
    for path in glob.glob("node_modules/.vite/vitest/*/results.json") + glob.glob("*/node_modules/.vite/vitest/*/results.json"):
        if os.path.getmtime(path) < since:
            continue
        root = os.path.abspath(os.path.join(os.path.dirname(path), "..", "..", "..", ".."))
        with open(path) as file:
            projects = json.load(file).get("projects", {})
        for project in projects.values():
            for name, result in project.get("files", {}).items():
                if result.get("failed") and result.get("lastRun", 0) >= since * 1000 and (root, name) not in failed:
                    failed.append((root, name))
    return failed


def unproven(report: str) -> str:
    """Why vitest's JSON report does not show that every test ran, "" when it does."""
    try:
        with open(report, encoding="utf-8") as file:
            skipped = json.load(file)["numPendingTests"]
    except (OSError, ValueError, KeyError):
        return "vitest wrote no report"
    return f"{skipped} test(s) skipped" if skipped else ""


def rerun_alone(failed: list[tuple[str, str]], env: dict[str, str]) -> bool:
    """Reruns each failed file alone at normal priority; whether every test of every one ran and passed."""
    print(f"heavy: vitest failed in {len(failed)} file(s); rerunning each alone at normal priority", file=sys.stderr, flush=True)
    passed = True
    for root, name in failed:
        # Windows starts neither npm's `npx` script nor its `npx.cmd` from a bare name, so there the rerun finds npx
        # through `sh`, as the run itself did.
        with tempfile.TemporaryDirectory(prefix="omp-heavy-") as directory:
            report = os.path.join(directory, "report.json")
            vitest = ["npx", "vitest", "run", name, "--reporter=default", "--reporter=json", f"--outputFile.json={report}"]
            command = ["sh", "-c", shlex.join(vitest)] if WINDOWS else vitest
            status = subprocess.run(command, cwd=root, env={**env, "VITEST_MAX_WORKERS": "1"}).returncode
            why = unproven(report)
        outcome = "failed" if status else f"not counted as passed, {why}" if why else "passed"
        print(f"heavy: {name} alone: {outcome}", file=sys.stderr, flush=True)
        passed = passed and outcome == "passed"
    return passed


def run(command: list[str], env: dict[str, str]) -> int:
    try:
        child = subprocess.Popen(command, env=env)
    except FileNotFoundError:
        print(f"heavy: command not found: {command[0]}", file=sys.stderr)
        return 127
    except PermissionError:
        print(f"heavy: permission denied: {command[0]}", file=sys.stderr)
        return 126
    # Ctrl-C already reaches the command through the terminal's process group; a kill aimed at this process alone is passed on.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    # Windows has no SIGHUP.
    for forwarded in (getattr(signal, name) for name in ("SIGTERM", "SIGHUP") if hasattr(signal, name)):
        signal.signal(forwarded, lambda number, _frame: child.send_signal(number))
    status = child.wait()
    return 128 - status if status < 0 else status


def with_timeout(env: dict[str, str], directory: str) -> dict[str, str]:
    """`env` with a `timeout` program last on its PATH where there is none: the one omp's shell has is built into that
    shell, so a command started from here cannot reach it."""
    if WINDOWS or shutil.which("timeout", path=env.get("PATH")):
        return env
    folder = os.path.join(directory, "bin")
    program = os.path.join(folder, "timeout")
    os.makedirs(folder, exist_ok=True)
    # Another heavy command may start the program meanwhile, so it appears under its name only once written in full.
    draft = f"{program}.{os.getpid()}"
    with open(draft, "w", encoding="utf-8") as file:
        file.write(f'#!/bin/sh\nexec {shlex.join([sys.executable, os.path.abspath(__file__), "--timeout"])} "$@"\n')
    os.chmod(draft, 0o755)
    os.replace(draft, program)
    return {**env, "PATH": f"{env.get('PATH') or os.defpath}{os.pathsep}{folder}"}


def duration(text: str) -> float:
    found = re.fullmatch(r"(\d+\.?\d*|\.\d+)([smhd]?)", text)
    if not found:
        raise argparse.ArgumentTypeError(f"invalid time interval '{text}'")
    return float(found[1]) * {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}[found[2]]


def signal_number(text: str) -> int:
    try:
        return int(text) if text.isdigit() else signal.Signals[f"SIG{text.upper().removeprefix('SIG')}"].value
    except KeyError:
        raise argparse.ArgumentTypeError(f"invalid signal '{text}'") from None


def timeout(args: list[str]) -> int:
    """GNU `timeout`: runs a command, stops it and what it started once the duration is over, and then exits 124."""
    parser = argparse.ArgumentParser(prog="timeout")
    parser.add_argument("-k", "--kill-after", type=duration)
    parser.add_argument("-s", "--signal", type=signal_number, default=signal.SIGTERM)
    parser.add_argument("--preserve-status", action="store_true")
    parser.add_argument("--foreground", action="store_true")
    parser.add_argument("duration", type=duration)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    options = parser.parse_args(args)
    if not options.command:
        parser.error("missing command")
    # A process group of its own lets one signal reach the command and everything it started.
    if not options.foreground and os.getpgrp() != os.getpid():
        os.setpgid(0, 0)

    def send(number: int) -> None:
        if options.foreground:
            child.send_signal(number)
            return
        if number != signal.SIGKILL:
            signal.signal(number, signal.SIG_IGN)
        os.killpg(0, number)

    try:
        child = subprocess.Popen(options.command)
    except FileNotFoundError:
        print(f"timeout: failed to run command '{options.command[0]}': No such file or directory", file=sys.stderr)
        return 127
    except PermissionError:
        print(f"timeout: failed to run command '{options.command[0]}': Permission denied", file=sys.stderr)
        return 126
    for forwarded in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(forwarded, lambda number, _frame: send(number))
    expired = False
    try:
        status = child.wait(options.duration or None)
    except subprocess.TimeoutExpired:
        expired = True
        send(options.signal)
        try:
            status = child.wait(options.kill_after or None)
        except subprocess.TimeoutExpired:
            send(signal.SIGKILL)
            status = child.wait()
    if expired and not options.preserve_status:
        return 124
    return 128 - status if status < 0 else status


def main(args: list[str]) -> int:
    if args[:1] == ["--timeout"]:
        return timeout(args[1:])
    if not args or args[0] in ("-h", "--help"):
        print(__doc__.strip(), file=sys.stderr)
        return 0 if args else 2
    command = ["sh" if WINDOWS else "/bin/sh", "-c", args[0]] if len(args) == 1 else args
    if os.environ.get("OMP_HEAVY_SLOT"):
        return run(command, dict(os.environ))
    # The dashboard's Resources page reads the same directory: src/server/heavy-focus.ts.
    default_directory = os.path.join(tempfile.gettempdir(), "omp-heavy") if WINDOWS else f"/tmp/omp-heavy-{os.getuid()}"
    directory = os.environ.get("OMP_HEAVY_DIR") or default_directory
    label = args[0] if len(args) == 1 else shlex.join(args)
    foreground = is_foreground(directory)
    try:
        index, _fd, pressure = acquire(directory, slot_count(), label, foreground, is_suite(label))
    except KeyboardInterrupt:
        return 130
    # Every slot, the reserved one included, may run vitest at once: splitting the cores keeps the total at or under them.
    workers = "1" if pressure != "normal" else str(max(1, (os.cpu_count() or 1) // (slot_count() + 1)))
    env = with_timeout({"VITEST_MAX_WORKERS": workers, **os.environ, "OMP_HEAVY_SLOT": str(index + 1)}, directory)
    rerun_env = dict(env)
    flags = lowered_priority(args, label, foreground)
    if sys.platform == "darwin" and flags != ["-b"]:
        os.setpriority(os.PRIO_DARWIN_PROCESS, 0, 0)
    if flags:
        # taskpolicy execs the command, so signals and the exit status are the command's own, but it exits 66
        # rather than 127 when the command is missing.
        if not shutil.which(command[0]):
            print(f"heavy: command not found: {command[0]}", file=sys.stderr)
            return 127
        command = [TASKPOLICY, *flags, *command]
        env = {"GIT_OPTIONAL_LOCKS": "0", **env}
    started_at = time.time()
    status = run(command, env)
    if status == 0 or not is_vitest(label):
        return status
    failed = failed_vitest_files(started_at)
    if not failed or len(failed) > RERUN_MAX_FILES or not rerun_alone(failed, rerun_env):
        return status
    print(f"heavy: every failed file passed alone, so the failures came from load: {', '.join(n for _, n in failed)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
