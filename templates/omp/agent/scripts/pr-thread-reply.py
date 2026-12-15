#!/usr/bin/env python3
"""Reply to GitHub pull request review threads, and optionally resolve them.

The body goes to `gh api graphql --input -` as a JSON variable, so backticks, `$`, and quotes never reach a shell.

  pr-thread-reply.py <owner/repo> <thread-id> (--body TEXT | --body-file PATH | stdin) [--resolve]
  pr-thread-reply.py <owner/repo> --batch FILE.json [--resolve]   # FILE holds {threadId: body}
"""
import argparse
import json
import subprocess
import sys

REPLY = "mutation($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: $thread, body: $body}) { comment { url } } }"
RESOLVE = "mutation($thread: ID!) { resolveReviewThread(input: {threadId: $thread}) { thread { isResolved } } }"


def graphql(query: str, variables: dict, dry_run: bool) -> None:
    payload = json.dumps({"query": query, "variables": variables})
    if dry_run:
        print(payload)
        return
    subprocess.run(["gh", "api", "graphql", "--input", "-"], input=payload, encoding="utf-8", check=True, stdout=subprocess.DEVNULL)


def main() -> int:
    # Windows' Python reads and writes the console's code page, not UTF-8, unless PYTHONUTF8 says otherwise.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("repo", help="owner/repo, for the reader; thread ids are global")
    parser.add_argument("thread", nargs="?", help="review thread node id (PRRT_...)")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--body", help="reply text")
    source.add_argument("--body-file", help="file holding the reply text")
    source.add_argument("--batch", help="JSON file of {threadId: body}")
    parser.add_argument("--resolve", action="store_true", help="resolve each thread after replying")
    parser.add_argument("--dry-run", action="store_true", help="print each GraphQL payload instead of sending it")
    args = parser.parse_args()

    if args.batch:
        if args.thread:
            parser.error("--batch takes no thread id")
        with open(args.batch, encoding="utf-8") as handle:
            replies = json.load(handle)
        if not isinstance(replies, dict) or not all(isinstance(v, str) for v in replies.values()):
            parser.error("--batch needs a JSON object of {threadId: body}")
    else:
        if not args.thread:
            parser.error("a thread id is required without --batch")
        if args.body is not None:
            body = args.body
        elif args.body_file:
            with open(args.body_file, encoding="utf-8") as handle:
                body = handle.read()
        else:
            body = sys.stdin.buffer.read().decode("utf-8")
        replies = {args.thread: body}

    for thread, body in replies.items():
        if not body.strip():
            parser.error(f"empty reply for {thread}")
        graphql(REPLY, {"thread": thread, "body": body}, args.dry_run)
        if args.resolve:
            graphql(RESOLVE, {"thread": thread}, args.dry_run)
        if not args.dry_run:
            print(f"replied{' and resolved' if args.resolve else ''}: {thread}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
