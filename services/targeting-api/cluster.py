"""KMeans strike-segment clustering for RINX targeting engine (PR-2)."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

_API_DIR = Path(__file__).resolve().parent
# Docker copies app files into /app; local dev keeps repo layout under services/targeting-api.
ROOT = _API_DIR if (_API_DIR / "main.py").exists() else _API_DIR.parents[2]
DEFAULT_FEATURES = ROOT / "data" / "voter-features-demo.json"

# Absolute priority-score tiers (same concept everywhere; thresholds match the feature store).
PRODUCTION_HIT_THRESHOLDS = (0.85, 0.70)
# Calibrated to voter-features-demo.json (p90≈0.67, p55≈0.58 across ~116 cluster outputs).
DEMO_HIT_THRESHOLDS = (0.67, 0.58)

PRESETS: dict[str, dict[str, float]] = {
    "balanced": {
        "border": 0.30,
        "spending": 0.25,
        "culture": 0.20,
        "establishment": 0.15,
        "redistricting": 0.10,
    },
    "hardline": {
        "border": 0.40,
        "spending": 0.25,
        "culture": 0.20,
        "establishment": 0.10,
        "redistricting": 0.05,
    },
    "turnout": {
        "border": 0.20,
        "spending": 0.15,
        "culture": 0.15,
        "establishment": 0.10,
        "redistricting": 0.10,
        "primaryBoost": 0.30,
    },
}

FEATURE_COLS = [
    "primaryPropensity",
    "generalTurnout",
    "borderScore",
    "spendingScore",
    "cultureScore",
    "establishmentLean",
]

LABELS = [
    ("borderScore", "GOP LOYALTY CORE"),
    ("spendingScore", "HIGH PROPENSITY"),
    ("cultureScore", "BALLOT DISCIPLINE"),
    ("establishmentLean", "ANTI-RINO SIGNAL"),
    ("primaryPropensity", "MOBILIZATION UPLIFT"),
]

META_COLS = [
    "gopPrimaryLoyalty",
    "trumpGeneralLoyalty",
    "gopGeneralLoyalty",
    "crossPrimaryPenalty",
    "gopLoyaltyComposite",
    "primaryPropensityRaw",
    "generalUpliftRep",
]

CHANNELS = ["digital", "mail", "doors"]
SEGMENT_SUFFIX = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"]

ADAPTIVE_GLOBAL_CAP = 0.35
ADAPTIVE_COVERAGE_TARGET = 0.15
RELATIVE_HOT_MIN_COUNT = 2


def features_path() -> Path:
    return Path(os.environ.get("RINX_VOTER_FEATURES", str(DEFAULT_FEATURES)))


def feature_backend() -> str:
    explicit = (os.environ.get("RINX_FEATURE_SOURCE") or "").strip().lower()
    if explicit in {"demo", "json", "aurora"}:
        return explicit
    if os.environ.get("RINX_DB_CLUSTER_ARN") or os.environ.get("RINX_DB_SECRET_ARN"):
        return "aurora"
    name = features_path().name.lower()
    if "demo" in name or name.endswith(".demo.json"):
        return "demo"
    return "json"


def is_demo_features(path: Path | None = None) -> bool:
    return feature_backend() == "demo"


def load_features(path: Path | None = None) -> list[dict[str, Any]]:
    """Load all JSON demo segments (legacy). Prefer load_features_for_districts."""
    p = path or features_path()
    with open(p, encoding="utf-8") as f:
        data = json.load(f)
    return data.get("segments", [])


def load_features_for_districts(
    districts: list[str],
    geography: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    backend = feature_backend()
    if backend == "aurora":
        from aurora_features import load_features_for_districts as aurora_load
        return aurora_load(districts, geography=geography)

    all_segments = load_features()
    wanted = set(districts)
    rows = [row for row in all_segments if row.get("cdId") in wanted]
    if not geography:
        return rows
    counties = {str(c).strip().upper() for c in (geography.get("counties") or []) if str(c).strip()}
    precincts = geography.get("precincts") or []
    if not counties and not precincts:
        return rows
    filtered: list[dict[str, Any]] = []
    for row in rows:
        county = str(row.get("countyDesc") or row.get("county") or "").strip().upper()
        precinct = str(row.get("precinctAbbrv") or row.get("precinct") or "").strip()
        if counties and county in counties:
            filtered.append(row)
            continue
        for item in precincts:
            if isinstance(item, dict):
                if (
                    county == str(item.get("county") or "").strip().upper()
                    and precinct == str(item.get("precinct") or "").strip()
                ):
                    filtered.append(row)
                    break
    return filtered


def hit_thresholds(path: Path | None = None) -> tuple[float, float]:
    if is_demo_features(path):
        return DEMO_HIT_THRESHOLDS
    return PRODUCTION_HIT_THRESHOLDS


def hit_rating(score: float, path: Path | None = None) -> str:
    hot_min, warm_min = hit_thresholds(path)
    if score >= hot_min:
        return "HOT"
    if score >= warm_min:
        return "WARM"
    return "COLD"


def metric_tier(value: float, *, high: float = 0.65, med: float = 0.4) -> str:
    if value >= high:
        return "HIGH"
    if value >= med:
        return "MED"
    return "LOW"


def segment_label(centroid: dict[str, float], meta: dict[str, float] | None = None) -> str:
    loyalty = (meta or {}).get("gopLoyaltyComposite", centroid.get("borderScore", 0))
    propensity = centroid.get("primaryPropensity", 0)
    if loyalty >= 0.65 and propensity >= 0.5:
        return "PRIMARY FIGHTERS"
    if loyalty >= 0.55:
        return "GOP LOYALTY CORE"
    if propensity >= 0.55:
        return "HIGH PROPENSITY POOL"
    if centroid.get("establishmentLean", 0) >= 0.6:
        return "ANTI-RINO SIGNAL"
    return "MIXED PRIMARY POOL"


def explain_segment(
    centroid: dict[str, float],
    cd_id: str,
    linked: list[dict[str, Any]],
    priority: float,
    meta: dict[str, float] | None = None,
) -> list[str]:
    lines: list[str] = []
    m = meta or {}
    propensity = centroid.get("primaryPropensity", 0)
    loyalty = m.get("gopLoyaltyComposite", centroid.get("borderScore", 0))
    pri_raw = m.get("primaryPropensityRaw", propensity)
    cross_pen = m.get("crossPrimaryPenalty", 0)

    if propensity >= 0.55:
        lines.append(f"High Propensity — modeled primary participation {pri_raw:.0%}")
    elif propensity < 0.35:
        lines.append("Low Propensity — persuasion + turnout focus")

    if loyalty >= 0.6:
        lines.append(
            f"GOP Loyalty strong — primary {m.get('gopPrimaryLoyalty', 0):.0%} "
            f"· Trump-cycle {m.get('trumpGeneralLoyalty', 0):.0%}"
        )
    elif loyalty < 0.4:
        lines.append("GOP Loyalty soft — verify before primary deploy")

    if cross_pen >= 0.08:
        lines.append("Cross-ballot primary activity — staff verify targeting")

    if m.get("generalUpliftRep", 0) >= 0.1:
        lines.append("General-election REP mobilization uplift applied")

    if linked:
        names = ", ".join(c.get("name", "") for c in linked[:2])
        lines.append(f"Linked target{'s' if len(linked) > 1 else ''}: {names}")

    lines.append(f"District {cd_id} · hit score {priority:.2f}")
    return lines[:5]


def aggregate_meta(members: list[dict[str, Any]]) -> dict[str, float]:
    if not members or META_COLS[0] not in members[0]:
        return {}
    total = sum(int(m.get("voterCount", 0)) for m in members) or 1
    out: dict[str, float] = {}
    for col in META_COLS:
        if col not in members[0]:
            continue
        out[col] = float(
            sum(int(m.get("voterCount", 0)) * float(m.get(col, 0) or 0) for m in members) / total
        )
    return out


def public_feature_meta(meta: dict[str, float]) -> dict[str, Any]:
    loyalty = meta.get("gopLoyaltyComposite", 0)
    propensity = meta.get("primaryPropensityRaw", meta.get("primaryPropensity", 0))
    return {
        "gopLoyaltyTier": metric_tier(loyalty),
        "propensityTier": metric_tier(propensity),
        "gopLoyaltyComposite": round(loyalty, 3),
        "primaryPropensity": round(propensity, 3),
        "gopPrimaryLoyalty": round(meta.get("gopPrimaryLoyalty", 0), 3),
        "trumpGeneralLoyalty": round(meta.get("trumpGeneralLoyalty", 0), 3),
        "crossPrimaryPenalty": round(meta.get("crossPrimaryPenalty", 0), 3),
    }


def _pool_at_floor(
    rows: list[dict[str, Any]],
    floor: float,
) -> tuple[int, int]:
    matched = [
        r for r in rows if float(r.get("primaryPropensity", 0) or 0) >= floor
    ]
    voters = sum(int(r.get("voterCount", 0) or 0) for r in matched)
    return len(matched), voters


def _percentile(sorted_values: list[float], p: float) -> float:
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return sorted_values[0]
    idx = p * (len(sorted_values) - 1)
    lo = int(idx)
    hi = min(lo + 1, len(sorted_values) - 1)
    frac = idx - lo
    return sorted_values[lo] * (1.0 - frac) + sorted_values[hi] * frac


def compute_adaptive_floor(
    rows: list[dict[str, Any]],
    k: int,
    *,
    global_cap: float = ADAPTIVE_GLOBAL_CAP,
    coverage_target: float = ADAPTIVE_COVERAGE_TARGET,
) -> float:
    """Per-CD propensity floor before KMeans (PR-21a-2)."""
    if not rows:
        return global_cap

    props = sorted(float(r.get("primaryPropensity", 0) or 0) for r in rows)
    voter_total = sum(int(r.get("voterCount", 0) or 0) for r in rows) or 1
    district_p25 = _percentile(props, 0.25)
    district_p10 = _percentile(props, 0.10)
    unique_props = sorted(set(props))

    floor_for_coverage = unique_props[0]
    for floor in unique_props:
        n_precincts, n_voters = _pool_at_floor(rows, floor)
        if n_voters / voter_total >= coverage_target or n_precincts >= k:
            floor_for_coverage = floor

    floor = min(global_cap, max(district_p25, floor_for_coverage))

    n_surviving, _ = _pool_at_floor(rows, floor)
    if n_surviving < k:
        for try_floor in reversed(unique_props):
            n_surviving, _ = _pool_at_floor(rows, try_floor)
            if n_surviving >= k:
                floor = try_floor
                break
        else:
            floor = district_p10
            n_surviving, _ = _pool_at_floor(rows, floor)
            if n_surviving < k:
                floor = props[0]

    return float(floor)


def resolve_min_primary(
    rows: list[dict[str, Any]],
    k: int,
    min_primary_override: float | None,
) -> float:
    if min_primary_override is not None:
        return float(min_primary_override)
    return compute_adaptive_floor(rows, k)


def relative_hit_rating(score: float, q25: float, q50: float, q75: float) -> str:
    if score >= q75:
        return "HOT"
    if score >= q50:
        return "WARM"
    return "COLD"


def build_segment_geography(members: list[dict[str, Any]]) -> dict[str, Any]:
    """County-first breakdown for donor explain/export (PR-21a-3)."""
    if not members:
        return {"counties": [], "topPrecincts": []}

    total = sum(int(m.get("voterCount", 0) or 0) for m in members) or 1
    by_county: dict[str, dict[str, int]] = {}
    precinct_rows: list[dict[str, Any]] = []

    for member in members:
        county = str(member.get("countyDesc") or "").strip().upper()
        precinct = str(member.get("precinctAbbrv") or "").strip()
        voters = int(member.get("voterCount", 0) or 0)
        if county:
            bucket = by_county.setdefault(county, {"voterCount": 0, "precinctCount": 0})
            bucket["voterCount"] += voters
            bucket["precinctCount"] += 1
        if county and precinct:
            pri_raw = float(member.get("primaryPropensityRaw", 0) or 0)
            precinct_rows.append(
                {
                    "county": county,
                    "precinct": precinct,
                    "precinctDesc": str(member.get("precinctDesc") or precinct).strip(),
                    "voterCount": voters,
                    "primaryFighterPct": round(pri_raw * 100, 1),
                }
            )

    counties = [
        {
            "county": county,
            "voterShare": round(data["voterCount"] / total, 4),
            "precinctCount": data["precinctCount"],
        }
        for county, data in by_county.items()
    ]
    counties.sort(key=lambda row: row["voterShare"], reverse=True)
    top_precincts = sorted(precinct_rows, key=lambda row: row["voterCount"], reverse=True)[:5]
    return {"counties": counties, "topPrecincts": top_precincts}


def apply_relative_hit_overlay(segments: list[dict[str, Any]]) -> str:
    """Re-label hitRating from CD-relative quartiles when absolute HOT count is low."""
    if not segments:
        return "absolute"

    hot_count = sum(1 for s in segments if s.get("hitRating") == "HOT")
    if hot_count >= RELATIVE_HOT_MIN_COUNT:
        for segment in segments:
            segment["hitRatingMode"] = "absolute"
        return "absolute"

    scores = [float(s.get("priorityScore") or 0) for s in segments]
    if len(scores) < 2:
        for segment in segments:
            segment["hitRatingMode"] = "absolute"
        return "absolute"

    q25, q50, q75 = np.percentile(scores, [25, 50, 75])
    for segment in segments:
        segment["hitRating"] = relative_hit_rating(
            float(segment.get("priorityScore") or 0),
            float(q25),
            float(q50),
            float(q75),
        )
        segment["hitRatingMode"] = "relative"
    return "relative"


def priority_score(centroid: dict[str, float], weights: dict[str, float], upset: float) -> float:
    base = (
        weights.get("border", 0.3) * centroid.get("borderScore", 0)
        + weights.get("spending", 0.25) * centroid.get("spendingScore", 0)
        + weights.get("culture", 0.2) * centroid.get("cultureScore", 0)
        + weights.get("establishment", 0.15) * (1 - centroid.get("establishmentLean", 0.5))
        + weights.get("redistricting", 0.1) * centroid.get("generalTurnout", 0)
    )
    if "primaryBoost" in weights:
        base += weights["primaryBoost"] * centroid.get("primaryPropensity", 0)
    return float(min(0.99, base * (0.65 + 0.35 * upset)))


def cluster_district(
    cd_id: str,
    rows: list[dict[str, Any]],
    k: int,
    min_primary: float | None,
    weights: dict[str, float],
    linked: list[dict[str, Any]],
    upset: float,
) -> tuple[list[dict[str, Any]], float]:
    floor_used = resolve_min_primary(rows, k, min_primary)
    filtered = [r for r in rows if float(r.get("primaryPropensity", 0) or 0) >= floor_used]
    if not filtered:
        filtered = rows
    if len(filtered) < k:
        k = max(1, min(k, len(filtered)))

    matrix = np.array([[r[c] for c in FEATURE_COLS] for r in filtered])
    scaler = StandardScaler()
    scaled = scaler.fit_transform(matrix)
    km = KMeans(n_clusters=k, n_init=10, random_state=42)
    labels = km.fit_predict(scaled)

    clusters: dict[int, list[dict[str, Any]]] = {}
    for row, lab in zip(filtered, labels):
        clusters.setdefault(int(lab), []).append(row)

    out: list[dict[str, Any]] = []
    for idx, (_, members) in enumerate(sorted(clusters.items())):
        voter_count = sum(int(m.get("voterCount", 0)) for m in members)
        centroid = {
            col: float(np.mean([m[col] for m in members]))
            for col in FEATURE_COLS
        }
        priority = priority_score(centroid, weights, upset)
        seg_id = f"{cd_id.lower().replace('-', '_')}_{SEGMENT_SUFFIX[idx % len(SEGMENT_SUFFIX)]}"
        meta = aggregate_meta(members) if members and META_COLS[0] in members[0] else {}
        segment = {
            "id": seg_id,
            "label": segment_label(centroid, meta),
            "cdId": cd_id,
            "voterCount": voter_count,
            "hitRating": hit_rating(priority, features_path()),
            "hitRatingMode": "absolute",
            "priorityScore": round(priority, 3),
            "recommendedChannel": CHANNELS[idx % len(CHANNELS)],
            "linkedCandidates": linked,
            "centroid": {k: round(v, 3) for k, v in centroid.items()},
            "explain": explain_segment(centroid, cd_id, linked, priority, meta),
        }
        if meta:
            segment["featureMeta"] = public_feature_meta(meta)
            segment["featureMetaStaff"] = {k: round(v, 3) for k, v in meta.items()}
        geo = build_segment_geography(members)
        if geo["counties"] or geo["topPrecincts"]:
            segment["geography"] = geo
        out.append(segment)
    out.sort(key=lambda s: s["priorityScore"], reverse=True)
    apply_relative_hit_overlay(out)
    return out, floor_used if min_primary is None else float(min_primary)


def resolve_upset(linked: list[dict[str, Any]]) -> float:
    if not linked:
        return 0.75
    return float(max(c.get("upset", 0.75) for c in linked))


def run_cluster_job(payload: dict[str, Any]) -> dict[str, Any]:
    preset = payload.get("preset", "balanced")
    if preset not in PRESETS:
        preset = "balanced"
    weights = PRESETS[preset]

    options = payload.get("options") or {}
    k_per = int(options.get("kPerDistrict", 4))
    min_primary_raw = options.get("minPrimaryPropensity")
    min_primary: float | None
    if min_primary_raw is None:
        min_primary = None
    else:
        min_primary = float(min_primary_raw)

    districts: list[str] = payload.get("districts") or []
    if not districts:
        raise ValueError("districts required")

    linked_by_cd: dict[str, list[dict[str, Any]]] = payload.get("linkedByDistrict") or {}

    geography = payload.get("geography")
    all_segments = load_features_for_districts(districts, geography=geography)
    by_cd: dict[str, list[dict[str, Any]]] = {}
    for row in all_segments:
        cd = row.get("cdId")
        if cd in districts:
            by_cd.setdefault(cd, []).append(row)

    segments: list[dict[str, Any]] = []
    by_district: dict[str, dict[str, Any]] = {}

    for cd_id in districts:
        rows = by_cd.get(cd_id, [])
        if not rows:
            continue
        linked = linked_by_cd.get(cd_id, [])
        upset = resolve_upset(linked)
        cd_segments, floor_used = cluster_district(
            cd_id, rows, k_per, min_primary, weights, linked, upset
        )
        segments.extend(cd_segments)
        hit_mode = cd_segments[0].get("hitRatingMode", "absolute") if cd_segments else "absolute"
        district_meta: dict[str, Any] = {
            "segmentIds": [s["id"] for s in cd_segments],
            "totalVoters": sum(s["voterCount"] for s in cd_segments),
            "hitRatingMode": hit_mode,
        }
        if min_primary is None:
            district_meta["adaptiveFloor"] = round(floor_used, 4)
        by_district[cd_id] = district_meta

    segments.sort(key=lambda s: s["priorityScore"], reverse=True)
    total_voters = sum(s["voterCount"] for s in segments)

    result_geo = geography if geography else None
    return {
        "status": "complete",
        "preset": preset,
        "districts": districts,
        "geography": result_geo,
        "featureSource": feature_backend(),
        "featureSet": "pr-12-nc-history" if feature_backend() == "aurora" else "demo",
        "bandSchemaVersion": 1 if feature_backend() == "aurora" else None,
        "summary": {
            "totalVoters": total_voters,
            "districtCount": len(by_district),
            "segmentCount": len(segments),
            "topSegmentId": segments[0]["id"] if segments else None,
        },
        "segments": segments,
        "byDistrict": by_district,
    }