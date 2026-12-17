"""Only a changed desktop version on main may publish automatically."""
import json
import os
import re
import subprocess
import tomllib
from pathlib import Path

frontend = Path("frontend")
tauri = frontend / "src-tauri"
manifest = frontend / "package.json"
version = json.loads(manifest.read_text())["version"]
npm_lock = json.loads((frontend / "package-lock.json").read_text())
rust_lock = tomllib.loads((tauri / "Cargo.lock").read_text())
versions = {
    "npm": version,
    "npm lock": npm_lock["version"],
    "npm root": npm_lock["packages"][""]["version"],
    "Tauri": json.loads((tauri / "tauri.conf.json").read_text())["version"],
    "Cargo": tomllib.loads((tauri / "Cargo.toml").read_text())["package"]["version"],
    "Cargo lock": next(p["version"] for p in rust_lock["package"] if p["name"] == "finch"),
}
if len(set(versions.values())) != 1 or not re.fullmatch(r"(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}", version):
    raise SystemExit(f"Expected matching major.minor.patch versions, got {versions}")

publish = False
if os.environ["GITHUB_REF"] == "refs/heads/main":
    event = os.environ["GITHUB_EVENT_NAME"]
    if event == "push":
        baseline = subprocess.check_output(["git", "show", f"{os.environ['BEFORE']}:{manifest}"])
        publish = json.loads(baseline)["version"] != version
    elif event == "workflow_dispatch":
        publish = os.environ.get("RETRY") == "true"

if publish and subprocess.check_output(["git", "tag", "--list", f"v{version}"]).strip():
    raise SystemExit(f"Tag v{version} already exists. Choose a new version.")

print(f"Finch {version}, publish = {publish}")
with open(os.environ["GITHUB_OUTPUT"], "a") as output:
    print(f"version={version}", file=output)
    print(f"publish={str(publish).lower()}", file=output)
