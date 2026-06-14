"""PR-11 direct smoke — run from services/targeting-api venv."""
import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..", "services", "targeting-api")
sys.path.insert(0, ROOT)

os.environ.setdefault("RINX_FEATURE_SOURCE", "aurora")
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")

from cluster import feature_backend, run_cluster_job

def main():
    print("backend:", feature_backend())
    job = run_cluster_job({
        "districts": ["NC-09", "NC-03"],
        "preset": "balanced",
        "linkedByDistrict": {
            "NC-09": [{"name": "Test", "upset": 0.8}],
            "NC-03": [{"name": "Test", "upset": 0.75}],
        },
        "options": {"kPerDistrict": 4, "minPrimaryPropensity": 0.2},
    })
    if job["status"] != "complete":
        raise SystemExit(f"status={job['status']}")
    if not job.get("segments"):
        raise SystemExit("no segments")
    mix = {}
    for seg in job["segments"]:
        mix[seg["hitRating"]] = mix.get(seg["hitRating"], 0) + 1
    print("OK:", job["featureSource"], job.get("featureSet"), job["summary"])
    print("OK: hit mix", mix)
    seg = job["segments"][0]
    print("sample:", seg["id"], seg["hitRating"], seg["voterCount"], seg.get("label"))
    if seg.get("featureMeta"):
        print("OK: featureMeta", seg["featureMeta"])
        assert "gopLoyaltyTier" in seg["featureMeta"]
        assert "propensityTier" in seg["featureMeta"]
    if seg.get("explain"):
        print("explain:", seg["explain"][0])

if __name__ == "__main__":
    main()