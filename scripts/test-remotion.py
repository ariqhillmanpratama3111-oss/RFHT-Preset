#!/usr/bin/env python3
"""Focused unit tests for RFHT's Remotion project validator."""
import importlib.util
import os
import tempfile
from pathlib import Path

os.environ.setdefault("RFHT_MEDIA_DATA", tempfile.mkdtemp(prefix="rfht-remotion-test-"))
module_path = Path(__file__).resolve().parents[1] / "media-server" / "api" / "main.py"
spec = importlib.util.spec_from_file_location("rfht_media_api_test", module_path)
if spec is None or spec.loader is None:
    raise RuntimeError("Could not load RFHT media API for tests.")
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)


def project(resolution="1080p", ratio="16:9", duration=15, fps=30, scenes=None):
    import json
    return json.dumps({
        "title": "Test Motion",
        "style": "Cinematic 2D",
        "resolution": resolution,
        "ratio": ratio,
        "duration": duration,
        "fps": fps,
        "scenes": scenes or [{"headline": "Scene One", "duration": 4, "shape": "sphere", "color": "#aabbcc"}],
    })


def expect_http_error(raw, expected_status):
    from fastapi import HTTPException
    try:
        api.normalize_motion_project(raw)
    except HTTPException as exc:
        assert exc.status_code == expected_status, f"Expected HTTP {expected_status}, got {exc.status_code}: {exc.detail}"
    else:
        raise AssertionError(f"Expected HTTP {expected_status} validation error.")


# Standard landscape and portrait UHD dimensions.
landscape = api.normalize_motion_project(project("2160p", "16:9", 30, 30))
assert (landscape["width"], landscape["height"], landscape["fps"]) == (3840, 2160, 24)
assert landscape["durationInFrames"] == 720
portrait = api.normalize_motion_project(project("4k", "9:16", 30, 30))
assert (portrait["width"], portrait["height"], portrait["fps"]) == (2160, 3840, 24)

# Square and 4:5 are bounded to the server's UHD pixel budget.
for ratio in ("1:1", "4:5"):
    result = api.normalize_motion_project(project("2160p", ratio, 30, 24))
    assert result["width"] <= 3840 and result["height"] <= 3840
    assert result["width"] * result["height"] <= 8_294_400
    assert result["fps"] == 24

# Resolution duration caps and ratio/FPS validation.
api.normalize_motion_project(project("720p", "16:9", 60, 30))
api.normalize_motion_project(project("1440p", "16:9", 45, 30))
expect_http_error(project("2160p", "16:9", 31, 24), 400)
expect_http_error(project("1440p", "16:9", 46, 24), 400)
expect_http_error(project("1080p", "3:2", 15, 24), 400)
expect_http_error(project("1080p", "16:9", 15, 25), 400)
expect_http_error("{" + (" " * 80_000) + "}", 413)

# User-controlled shape and color are reduced to safe allowlisted values.
safe = api.normalize_motion_project(project(scenes=[{
    "headline": "  Hello Motion  ", "duration": 4, "shape": "<script>", "color": "url(javascript:alert(1))",
    "layout": "quote", "action": "A structured animation scene", "narration": "Hello",
}]))
scene = safe["scenes"][0]
assert scene["headline"] == "Hello Motion"
assert scene["shape"] == "torus"
assert scene["color"] == "#9b83ff"
assert scene["layout"] == "quote"
unsafe_layout = api.normalize_motion_project(project(scenes=[{"layout": "<script>", "headline": "safe"}]))
assert unsafe_layout["scenes"][0]["layout"] == ""
assert len(api.normalize_motion_project(project(scenes=[{"headline": str(i)} for i in range(15)]))["scenes"]) == 12


# Exercise the actual authenticated MP4 byte-range route using a temporary job file.
from fastapi.testclient import TestClient
import time

test_root = Path(os.environ["RFHT_MEDIA_DATA"]).resolve()
api.DATA_DIR = test_root
api.JOBS_DIR = test_root / "jobs"
api.DB_PATH = test_root / "jobs.sqlite3"
api.JOBS_DIR.mkdir(parents=True, exist_ok=True)
api.API_TOKEN = "remotion-unit-test-token"
job_id = "a" * 32
job_dir = api.JOBS_DIR / job_id
job_dir.mkdir(parents=True, exist_ok=True)
mp4_path = job_dir / "output.mp4"
mp4_bytes = bytes(range(256)) * 40
mp4_path.write_bytes(mp4_bytes)
now = time.time()
with api.db() as conn:
    conn.execute(
        "INSERT INTO jobs (id,kind,status,progress,message,input_path,output_path,input_name,output_name,options_json,error,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (job_id, "motion-render", "succeeded", 100, "done", str(job_dir / "project.json"), str(mp4_path), "test", "test.mp4", "{}", "", now, now),
    )
client = TestClient(api.app)
assert client.get(f"/api/v1/motion/renders/{job_id}/preview").status_code == 401
headers = {"Authorization": f"Bearer {api.API_TOKEN}"}
partial = client.get(f"/api/v1/motion/renders/{job_id}/preview", headers={**headers, "Range": "bytes=100-199"})
assert partial.status_code == 206
assert partial.headers.get("content-range") == f"bytes 100-199/{len(mp4_bytes)}"
assert partial.headers.get("accept-ranges") == "bytes"
assert len(partial.content) == 100 and partial.content == mp4_bytes[100:200]
invalid_range = client.get(f"/api/v1/motion/renders/{job_id}/preview", headers={**headers, "Range": "bytes=999999-"})
assert invalid_range.status_code == 416
full = client.get(f"/api/v1/motion/renders/{job_id}/preview", headers=headers)
assert full.status_code == 200 and full.content == mp4_bytes

print("Remotion API tests passed: 720p/1080p/2K/4K, portrait/square ratios, duration/FPS guards, 8.29MP cap, scene sanitization, input-size limits, safe scene layouts, authentication, and real HTTP byte-range streaming.")
