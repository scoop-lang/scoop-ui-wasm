"""Build one independently publishable candidate per Wasm GC library."""

import argparse
import json
import os
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = "wasm32-unknown-wasmgc"
PUBLIC = "https://registry.scoop-lang.org/"
BINDINGS = ("scoop.js", "scoop.js.runtime", "scoop.ui.wasm.bridge")
LIBRARIES = {"scoop.ui.wasm": ROOT / "src/scoop.ui.wasm"}
LIBRARIES.update({name: ROOT / "js-binding/src" / name for name in BINDINGS})


def version(name):
    return tomllib.loads((LIBRARIES[name] / "Cone.toml").read_text())["cone"]["version"]


def select(tag):
    for name in LIBRARIES:
        if tag == f"scoop/{name}/v{version(name)}":
            return name
    raise ValueError(f"Not a release tag for a current Wasm GC library: {tag!r}")


def inspect(candidate, name):
    index = json.loads((candidate / f"packages/scoop/{name}.json").read_bytes())
    (record,) = index["versions"]
    expected = version(name)
    if (
        (index["group"], index["name"], record["version"], record["kind"])
        != ("scoop", name, expected, "library")
        or record["supported-targets"] != [TARGET]
        or record["yanked"]
    ):
        raise ValueError(f"Unexpected index for {name}")
    metadata = json.loads((candidate / f"metadata/scoop/{name}/{expected}.json").read_bytes())
    for field in (
        "authors",
        "license",
        "repository",
        "documentation",
        "readme",
        "long-description",
    ):
        if not metadata["metadata"].get(field):
            raise ValueError(f"{name} has no {field}")

    archive = candidate / f"archives/scoop/{name}/{expected}.tar.zst"
    files = set(subprocess.check_output(["tar", "-tf", archive], text=True).splitlines())
    required = {"README.md", "LICENSE-APACHE", "LICENSE-MIT", "Cone.toml"}
    root = LIBRARIES[name]
    required.update(p.relative_to(root).as_posix() for p in (root / "src").rglob("*.scoop"))
    if name == "scoop.js.runtime":
        required.add("native/bridge.c")
    if name == "scoop.ui.wasm":
        required.add("native/html.c")
    if missing := required - files:
        raise ValueError(f"{name} archive missing {missing}")

    manifest = tomllib.loads(
        subprocess.check_output(["tar", "-xOf", archive, "Cone.toml"], text=True)
    )
    deps = manifest.get("dependencies", {})
    if "overrides" in manifest or any("path" in dep or "artifact" in dep for dep in deps.values()):
        raise ValueError(f"{name} retains a local dependency")
    if name == "scoop.ui.wasm.bridge":
        runtime = deps["scoop:scoop.js.runtime"]
        if runtime.get("registry") != PUBLIC or not runtime.get("version"):
            raise ValueError("UI bridge must depend on the public JS runtime")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tools", type=Path, help="scoop-base-cones checkout")
    parser.add_argument("compiler", type=Path, help="scoop checkout for the installed version")
    parser.add_argument("out", type=Path)
    parser.add_argument("--tag", help="Select the only candidate eligible for upload")
    args = parser.parse_args()
    selected = select(args.tag) if args.tag is not None else None
    scripts = args.tools / "scripts/registry"
    release = [sys.executable, scripts / "release.py"]
    for name, root in LIBRARIES.items():
        tag = f"scoop/{name}/v{version(name)}"
        plan = json.loads(subprocess.check_output([*release, "plan", ROOT, args.compiler, tag]))
        if (
            plan["targets"] != [TARGET]
            or plan["matrix"]["include"]
            or plan["helper"]
            or ROOT / plan["path"] != root
            or plan["name"] != name
        ):
            raise ValueError(f"Unexpected plan for {tag}")
        candidate = args.out / name
        subprocess.run(
            [*release, "package", ROOT, args.out / "native", candidate],
            env={**os.environ, "CONE_PLAN": json.dumps(plan)},
            check=True,
        )
        inspect(candidate, name)
        subprocess.run(
            [
                sys.executable,
                scripts / "test_publication.py",
                args.compiler / "tooling/registry",
                candidate,
            ],
            check=True,
        )
        print(f"Verified {tag}", flush=True)

    if selected and os.getenv("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
            print(f"name={selected}", file=stream)


if __name__ == "__main__":
    main()
