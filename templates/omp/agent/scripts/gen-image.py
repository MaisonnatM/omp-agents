#!/usr/bin/env python3
"""Generate images with the OpenAI image API or a fal.ai model, and print the path of each file written.

Keys come from the macOS keychain, never from .env files:
  security add-generic-password -a "$USER" -s openai-api-key -w   # OpenAI
  security add-generic-password -a "$USER" -s fal-key -w          # fal.ai

Examples:
  gen-image.py --out prototypes/mascot "a friendly otter mascot, flat vector, white background" --n 4
  gen-image.py --out prototypes/mascot --image prototypes/mascot/otter-2.png "same otter, waving"
  gen-image.py --provider fal --model fal-ai/flux/dev --out prototypes/hero "isometric city at dusk"
  gen-image.py --provider fal --model fal-ai/flux/dev/image-to-image --param image_url=@sketch.png --out out "watercolor"
"""

import argparse
import base64
import json
import mimetypes
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

KEYCHAIN = {"openai": "openai-api-key", "fal": "fal-key"}
DEFAULT_MODEL = {"openai": "gpt-image-1", "fal": "fal-ai/flux/dev"}
EXTENSIONS = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}


def keychain_key(provider):
    service = KEYCHAIN[provider]
    result = subprocess.run(["security", "find-generic-password", "-s", service, "-w"], capture_output=True, text=True)
    if result.returncode != 0 or not result.stdout.strip():
        sys.exit(f"No {provider} key in the keychain. Add it with: security add-generic-password -a \"$USER\" -s {service} -w")
    return result.stdout.strip()


def request(url, headers, body):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=headers), timeout=600) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        sys.exit(f"{url} answered HTTP {error.code}: {error.read().decode(errors='replace')[:2000]}")


def data_uri(path):
    mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(Path(path).read_bytes()).decode()}"


def param_value(raw):
    if raw.startswith("@"):
        return data_uri(raw[1:])
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return raw


def extra_params(pairs):
    params = {}
    for pair in pairs:
        key, sep, raw = pair.partition("=")
        if not sep:
            sys.exit(f"--param {pair}: expected key=value")
        value = param_value(raw)
        if key in params:
            params[key] = (params[key] if isinstance(params[key], list) else [params[key]]) + [value]
        else:
            params[key] = value
    return params


def multipart(fields, files):
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    for name, path in files:
        mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
        head = f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{Path(path).name}"\r\nContent-Type: {mime}\r\n\r\n'
        parts.append(head.encode() + Path(path).read_bytes() + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def openai_images(args, key):
    fields = {"model": args.model, "prompt": args.prompt, "n": args.n, "size": args.size, **extra_params(args.param)}
    headers = {"Authorization": f"Bearer {key}"}
    if args.image:
        flat = {name: value if isinstance(value, str) else json.dumps(value) for name, value in fields.items()}
        body, headers["Content-Type"] = multipart(flat, [("image[]", path) for path in args.image])
        url = "https://api.openai.com/v1/images/edits"
    else:
        body, headers["Content-Type"] = json.dumps(fields).encode(), "application/json"
        url = "https://api.openai.com/v1/images/generations"
    result = json.loads(request(url, headers, body))
    for item in result["data"]:
        if item.get("b64_json"):
            yield base64.b64decode(item["b64_json"]), "image/png"
        else:
            yield fetch(item["url"])


def fal_images(args, key):
    payload = {"prompt": args.prompt, "num_images": args.n, "output_format": "png", **extra_params(args.param)}
    if args.size != "auto":
        width, _, height = args.size.partition("x")
        payload.setdefault("image_size", {"width": int(width), "height": int(height)})
    if args.image:
        payload.setdefault("image_urls", [data_uri(path) for path in args.image])
    headers = {"Authorization": f"Key {key}", "Content-Type": "application/json"}
    result = json.loads(request(f"https://fal.run/{args.model}", headers, json.dumps(payload).encode()))
    images = result.get("images") or ([result["image"]] if result.get("image") else [])
    if not images:
        sys.exit(f"{args.model} returned no images: {json.dumps(result)[:2000]}")
    for image in images:
        if image["url"].startswith("data:"):
            head, _, data = image["url"].partition(",")
            yield base64.b64decode(data), head[5:].split(";")[0]
        else:
            yield fetch(image["url"])


def fetch(url):
    with urllib.request.urlopen(url, timeout=300) as response:
        return response.read(), response.headers.get_content_type()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("prompt")
    parser.add_argument("--out", required=True, help="directory to write the images to, created if missing")
    parser.add_argument("--provider", choices=sorted(KEYCHAIN), default="openai")
    parser.add_argument("--model", help=f"model ID, default {DEFAULT_MODEL['openai']} for openai and {DEFAULT_MODEL['fal']} for fal")
    parser.add_argument("--n", type=int, default=1, help="number of images")
    parser.add_argument("--size", default="1024x1024", help="WIDTHxHEIGHT, or auto (openai: 1024x1024, 1536x1024, 1024x1536, auto)")
    parser.add_argument("--image", action="append", default=[], help="reference image to edit or keep consistent with; repeatable (openai: edits endpoint, fal: image_urls)")
    parser.add_argument("--param", action="append", default=[], help="extra model input key=value; JSON values parse, @file becomes a data URI, a repeated key becomes a list (e.g. quality=high, background=transparent)")
    parser.add_argument("--name", help="file name stem, default a slug of the prompt")
    args = parser.parse_args()
    args.model = args.model or DEFAULT_MODEL[args.provider]

    key = keychain_key(args.provider)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stem = args.name or re.sub(r"[^a-z0-9]+", "-", args.prompt.lower()).strip("-")[:48] or "image"
    stamp = time.strftime("%Y%m%d-%H%M%S")
    images = openai_images(args, key) if args.provider == "openai" else fal_images(args, key)
    for index, (data, mime) in enumerate(images, 1):
        path = out / f"{stem}-{stamp}-{index}.{EXTENSIONS.get(mime, 'png')}"
        path.write_bytes(data)
        print(path.resolve())


if __name__ == "__main__":
    main()
