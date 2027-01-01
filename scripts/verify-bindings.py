"""Resolve the two example providers outside the workspace, then link offline."""

import argparse
import json
import shutil
import subprocess
import tempfile
import threading
import tomllib
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import tomli_w
from registry_candidates import BINDINGS, LIBRARIES, PUBLIC, ROOT, TARGET, version

FIXTURES = ROOT / "tests/registry"


def run(*args, cwd):
    subprocess.run(args, cwd=cwd, check=True)


@contextmanager
def sources(work, candidates, bridge_only):
    if not candidates:
        yield {}
        return

    # The merged registry is only for local testing. Each uploaded index stays independent.
    registry = work / "registry"
    run("scoop-pm", "registry", "init", "--root", registry, cwd=work)
    names = ("scoop.ui.wasm.bridge",) if bridge_only else BINDINGS
    for name in names:
        archive = candidates / name / f"archives/scoop/{name}/{version(name)}.tar.zst"
        run("scoop-pm", "registry", "add", "--root", registry, archive, cwd=work)
    handler = partial(SimpleHTTPRequestHandler, directory=str(registry))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield {name: f"http://127.0.0.1:{server.server_port}/" for name in names}
        finally:
            server.shutdown()
            thread.join()


def resolve(work, entry, provider, sources):
    ui = entry == "widgets"
    names = BINDINGS if ui else ("scoop.js", "scoop.js.runtime")
    example = ROOT / "js-binding/examples" / provider
    library = work / provider / "library"
    project = work / provider / "entry"
    shutil.copytree(example / "src", library / "src")
    manifest = tomllib.loads((example / "Cone.toml").read_text())
    manifest["dependencies"]["scoop:scoop.js"] = "=" + version("scoop.js")
    (library / "Cone.toml").write_text(tomli_w.dumps(manifest))

    # The widget gets the runtime transitively through the packaged bridge.
    deps = {f"demo:{provider}": {"path": "../library"}, "scoop:scoop.json": "0.2.0"}
    if ui:
        deps["scoop:scoop.ui"] = "0.2.0"
    api = "scoop.ui.wasm.bridge" if ui else "scoop.js.runtime"
    deps[f"scoop:{api}"] = "=" + version(api)
    consumer = {
        "schema": 1,
        "cone": {
            "group": "bindings",
            "name": entry,
            "version": "0.1.0",
            "kind": "executable",
            "supported-targets": [TARGET],
        },
        "dependencies": deps,
    }
    # Unqualified dependencies inside a registry package inherit that registry.
    # Keep published libraries on the public index even when their parent is a candidate.
    overrides = {}
    for name in names:
        if name in sources:
            for key in tomllib.loads((LIBRARIES[name] / "Cone.toml").read_text()).get(
                "dependencies", {}
            ):
                if key != "scoop:scoop.core":
                    overrides.setdefault(key, {"registry": PUBLIC})
            overrides["scoop:" + name] = {"registry": sources[name]}
    if overrides:
        consumer["overrides"] = overrides
    (project / "src").mkdir(parents=True)
    shutil.copyfile(FIXTURES / f"{entry}.scoop", project / "src/main.scoop")
    (project / "Cone.toml").write_text(tomli_w.dumps(consumer))
    flags = ["--target", TARGET, "--package-cache-dir", work / "packages"]
    run("scoop-pm", "resolve", ".", *flags, cwd=project)
    # resolve populates source packages only. Fetch the target's native archives too.
    run("scoop-pm", "fetch", ".", "--locked", *flags, cwd=project)

    (resolution,) = tomllib.loads((project / "Cone.lock").read_text())["resolutions"]
    nodes = {node["coordinate"]: node["source"] for node in resolution["nodes"]}
    for name in names:
        key = f"scoop:{name}:{version(name)}"
        source = nodes[key]
        if source["kind"] != "registry" or source["registry"] != sources.get(name, PUBLIC):
            raise ValueError(f"Unexpected source for {key}: {source}")
        print(f"{entry} uses {key} from {source['registry']} ({source['sha256']})", flush=True)
    if not ui and any(key.startswith("scoop:scoop.ui") for key in nodes):
        raise ValueError("The headless service unexpectedly depends on UI")

    query = subprocess.check_output(
        [
            "scoop-lsp",
            "query",
            "members",
            project / "src/main.scoop",
            "--project",
            project,
            *flags,
            "--provider",
            f"demo:{provider}:{manifest['cone']['version']}",
            "--purpose",
            "production",
            "--format",
            "json",
        ],
        cwd=project,
    )
    items = json.loads(query)["result"]["items"]
    if not any(
        a["name"] == "JsExport" and a["declaringCone"] == "scoop:scoop.js:" + version("scoop.js")
        for item in items
        for candidate in item["candidates"]
        for method in candidate.get("methods", [])
        for a in method.get("annotations", [])
    ):
        raise ValueError(f"Missing @JsExport on {provider}")
    return project


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidates", type=Path, help="Omit to verify the public registry")
    parser.add_argument("--bridge-only", action="store_true", help="Use public JS dependencies")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp).resolve()
        candidates = args.candidates.resolve() if args.candidates else None
        with sources(work, candidates, args.bridge_only) as registries:
            service = resolve(work, "service", "scores", registries)
            widgets = resolve(work, "widgets", "widgets", registries)

        # No server is listening now. Use the locked packages and a fresh compiler cache.
        for name, project in [("service", service), ("widgets", widgets)]:
            output = work / f"{name}.web"
            run(
                "scoop",
                "build",
                ".",
                "--target",
                TARGET,
                "--release",
                "--locked",
                "--offline",
                "--package-cache",
                work / "packages",
                "--cache-dir",
                work / "cache",
                "-o",
                output,
                cwd=project,
            )
            for file in ("app.mjs", "app.wasm", "native.mjs", "native.wasm", "resources.json"):
                if not (output / file).stat().st_size:
                    raise ValueError(f"Empty {name}.web/{file}")
            if name == "service":
                run("node", FIXTURES / "service.mjs", output / "app.mjs", cwd=work)
            print(f"Verified {name}.web", flush=True)


if __name__ == "__main__":
    main()
