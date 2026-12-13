import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
ZIP_OUT = ROOT / "cs2-pixels-deploy.zip"

def build():
    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "static" / "maps").mkdir(parents=True, exist_ok=True)
    (DIST / "data").mkdir(parents=True, exist_ok=True)

    # Copy root PWA entry files
    shutil.copy2(ROOT / "static" / "index.html", DIST / "index.html")
    shutil.copy2(ROOT / "static" / "manifest.json", DIST / "manifest.json")
    shutil.copy2(ROOT / "static" / "sw.js", DIST / "sw.js")
    (DIST / ".nojekyll").write_text("", encoding="utf-8")

    # Copy static assets
    for fname in ["styles.css", "app.js", "icon.svg"]:
        shutil.copy2(ROOT / "static" / fname, DIST / "static" / fname)

    for png in (ROOT / "static" / "maps").glob("*.png"):
        shutil.copy2(png, DIST / "static" / "maps" / png.name)

    # Copy lineups.json normalizing radar URLs to relative paths for both root & subpath hosting
    db = json.loads((ROOT / "data" / "lineups.json").read_text(encoding="utf-8"))
    for m in db.get("maps", []):
        if m.get("radar_url", "").startswith("/static/"):
            m["radar_url"] = "." + m["radar_url"]
        if m.get("radar_lower_url", "").startswith("/static/"):
            m["radar_lower_url"] = "." + m["radar_lower_url"]
    (DIST / "data" / "lineups.json").write_text(
        json.dumps(db, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Also create a clean ZIP for 1-click upload on Netlify / Cloudflare Pages
    if ZIP_OUT.exists():
        ZIP_OUT.unlink()
    with zipfile.ZipFile(ZIP_OUT, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(DIST.rglob("*")):
            if path.is_file():
                zf.write(path, path.relative_to(DIST))

    total_bytes = sum(p.stat().st_size for p in DIST.rglob("*") if p.is_file())
    print(f"Built dist/ cleanly! {len(list(DIST.rglob('*')))} entries | {total_bytes/1024:.1f} KB")
    print(f"ZIP ready: {ZIP_OUT} ({ZIP_OUT.stat().st_size/1024:.1f} KB)")

if __name__ == "__main__":
    build()
