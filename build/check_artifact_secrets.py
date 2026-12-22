"""Scan an allowlisted Pages artifact with a supplied, pinned Gitleaks binary.

Never change a source or deployed file. Scan a disposable copy, omitting only
release manifest digests independently verified against that artifact's bytes.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory


SHA = re.compile(r"[a-f0-9]{64}")
VERSION = "8.30.1"


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Artifact manifest contains duplicate keys")
    return result


def verified_manifest(artifact):
    if any(path.is_symlink() for path in artifact.rglob("*")):
        raise ValueError("Artifact contains a symbolic link")
    manifest = json.loads((artifact / "files.json").read_text(encoding="utf-8"), object_pairs_hook=unique_keys)
    digests = manifest["sha256"]
    if not isinstance(digests, dict) or not digests or set(digests) != set(manifest["files"] + manifest.get("pdf", [])):
        raise ValueError("Artifact manifest does not enumerate its hashed files")
    original = dict(digests)
    for name, digest in digests.items():
        path = PurePosixPath("index.html" if name == "./" else name)
        if path.is_absolute() or ".." in path.parts or not isinstance(digest, str) or not SHA.fullmatch(digest):
            raise ValueError("Artifact manifest contains an invalid asset digest entry")
        target = artifact.joinpath(*path.parts).resolve()
        if not target.is_relative_to(artifact) or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise ValueError("Artifact bytes do not match the manifest")
        digests[name] = "verified-asset-digest"
    pack = None
    if manifest.get("pdf"):
        pack = json.loads((artifact / "js/pdf-pack.json").read_text(encoding="utf-8"), object_pairs_hook=unique_keys)
        if pack != {name: original[name] for name in manifest["pdf"]}:
            raise ValueError("PDF pack digests do not match the verified manifest")
        pack = {name: "verified-asset-digest" for name in pack}
    return manifest, pack


def scan(artifact, binary):
    actual = subprocess.check_output([binary, "version"], text=True).strip().removeprefix("v")
    if actual != VERSION:
        raise ValueError("Unexpected Gitleaks version")
    cleaned, pack = verified_manifest(artifact)
    with TemporaryDirectory(prefix="ultima-asset-scan-") as tmp:
        copy = Path(tmp) / "artifact"
        shutil.copytree(artifact, copy)
        (copy / "files.json").write_text(json.dumps(cleaned), encoding="utf-8")
        if pack is not None:
            (copy / "js/pdf-pack.json").write_text(json.dumps(pack), encoding="utf-8")
        return subprocess.run([binary, "dir", "--redact=100", "--no-banner", str(copy)], check=False).returncode


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact", type=Path, required=True)
    parser.add_argument("--gitleaks", type=Path, required=True)
    args = parser.parse_args()
    try:
        raise SystemExit(scan(args.artifact.resolve(), str(args.gitleaks.resolve())))
    except (ValueError, OSError, KeyError, TypeError, subprocess.CalledProcessError):
        parser.exit(2, "Artifact secret check could not verify its input.\n")
