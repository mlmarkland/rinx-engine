"""PR-21b: Tier B COI suggestion engine (Package A + county pres results 2020/2024)."""
from __future__ import annotations

import json
import math
import os
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from aurora_features import aurora_config
from county_pres_results import normalize_county_name
from nc_history_config import MODELED_PRIMARIES, TRUMP_GENERALS
from staff_ops import _sql_json, _sql_literal, _sql_text_array, execute_sql, query_sql

COI_BEHAVIOR_BATCH_SIZE = 5
COI_DATA_API_TIMEOUT_SEC = 40
from state_registry import require_live_state

CORR_THRESHOLD = 0.7
RESULTS_SIM_THRESHOLD = 0.85
MAX_COI_COMPONENT_SIZE = 6
TRUMP_FILE_YEARS = ("11/03/2020 GENERAL", "11/05/2024 GENERAL")


@dataclass
class CoiRunReport:
    state_code: str
    run_id: str
    suggestions: list[dict[str, Any]] = field(default_factory=list)
    edge_count: int = 0
    notes: list[str] = field(default_factory=list)


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def load_adjacency(state_code: str) -> dict[str, list[str]]:
    code = state_code.strip().upper()
    path = _repo_root() / "data" / f"{code.lower()}-county-adjacency.json"
    if not path.is_file():
        raise FileNotFoundError(f"Missing adjacency file: {path}")
    payload = json.loads(path.read_text(encoding="utf-8"))
    return payload.get("adjacency") or {}


def load_name_to_fips(state_code: str) -> dict[str, str]:
    code = state_code.strip().upper()
    path = _repo_root() / "data" / f"{code.lower()}-county-adjacency.json"
    payload = json.loads(path.read_text(encoding="utf-8"))
    return payload.get("nameToFips") or {}


def pearson(a: list[float], b: list[float]) -> float | None:
    if len(a) != len(b) or len(a) < 2:
        return None
    mean_a = sum(a) / len(a)
    mean_b = sum(b) / len(b)
    num = sum((x - mean_a) * (y - mean_b) for x, y in zip(a, b))
    den_a = math.sqrt(sum((x - mean_a) ** 2 for x in a))
    den_b = math.sqrt(sum((y - mean_b) ** 2 for y in b))
    if den_a == 0 or den_b == 0:
        return None
    return num / (den_a * den_b)


def results_similarity(pct_a: dict[int, float], pct_b: dict[int, float]) -> float | None:
    years = [y for y in (2020, 2024) if y in pct_a and y in pct_b]
    if len(years) < 2:
        return None
    mean_diff = sum(abs(pct_a[y] - pct_b[y]) for y in years) / len(years)
    return max(0.0, 1.0 - mean_diff / 0.15)


def build_county_behavior_sql(
    state_code: str = "NC",
    *,
    counties: list[str] | None = None,
) -> str:
    """County-level primary + Trump 2020/2024 participation vectors from voter file."""
    primaries = ", ".join("'" + p.replace("'", "''") + "'" for p in MODELED_PRIMARIES)
    trump_2020, trump_2024 = TRUMP_FILE_YEARS
    elections = f"{primaries}, '{trump_2020}', '{trump_2024}'"
    county_filter = ""
    if counties:
        county_literals = ", ".join(_sql_literal(normalize_county_name(c)) for c in counties)
        county_filter = f" AND UPPER(TRIM(county_desc)) IN ({county_literals})"
    return f"""
WITH active AS (
  SELECT
    UPPER(TRIM(county_desc)) AS county_desc,
    ncid AS nc_id
  FROM voter_registration
  WHERE status_cd = 'A'{county_filter}
),
county_sizes AS (
  SELECT county_desc, COUNT(*)::float AS n_voters FROM active GROUP BY county_desc
),
hist AS (
  SELECT ncid, election_desc, voted_party_cd
  FROM voter_history
  WHERE election_desc IN ({elections})
),
primary_rates AS (
  SELECT
    a.county_desc,
    h.election_desc,
    COUNT(DISTINCT a.nc_id)::float / NULLIF(cs.n_voters, 0) AS participation_rate
  FROM active a
  JOIN county_sizes cs ON cs.county_desc = a.county_desc
  JOIN hist h ON h.ncid = a.nc_id
    AND h.election_desc IN ({primaries})
  GROUP BY a.county_desc, h.election_desc, cs.n_voters
),
trump_rates AS (
  SELECT
    a.county_desc,
    h.election_desc,
    AVG(CASE WHEN NULLIF(TRIM(h.voted_party_cd), '') = 'REP' THEN 1.0 ELSE 0.0 END)::float AS rep_ballot_rate
  FROM active a
  JOIN hist h ON h.ncid = a.nc_id
    AND h.election_desc IN ('{trump_2020}', '{trump_2024}')
  GROUP BY a.county_desc, h.election_desc
)
SELECT
  cs.county_desc,
  {", ".join(
    f"MAX(CASE WHEN pr.election_desc = '{p}' THEN pr.participation_rate END) AS p_{i}"
    for i, p in enumerate(MODELED_PRIMARIES)
  )},
  MAX(CASE WHEN tr.election_desc = '{trump_2020}' THEN tr.rep_ballot_rate END) AS t_2020,
  MAX(CASE WHEN tr.election_desc = '{trump_2024}' THEN tr.rep_ballot_rate END) AS t_2024
FROM county_sizes cs
LEFT JOIN primary_rates pr ON pr.county_desc = cs.county_desc
LEFT JOIN trump_rates tr ON tr.county_desc = cs.county_desc
GROUP BY cs.county_desc
ORDER BY cs.county_desc
"""


def _coi_query_timeout_sec() -> int:
    raw = (os.environ.get("RINX_COI_STATEMENT_TIMEOUT_SEC") or str(COI_DATA_API_TIMEOUT_SEC)).strip()
    try:
        return max(10, min(int(raw), COI_DATA_API_TIMEOUT_SEC))
    except ValueError:
        return COI_DATA_API_TIMEOUT_SEC


def _behavior_from_rows(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows:
        county = normalize_county_name(row.get("county_desc") or "")
        primary = [
            float(row.get(f"p_{i}") or 0.0)
            for i in range(len(MODELED_PRIMARIES))
        ]
        out[county] = {
            "primary": primary,
            "trump_file": [
                float(row.get("t_2020") or 0.0),
                float(row.get("t_2024") or 0.0),
            ],
        }
    return out


def load_county_behavior(
    state_code: str = "NC",
    *,
    counties: list[str] | None = None,
) -> dict[str, dict[str, Any]]:
    require_live_state(state_code)
    county_list = [normalize_county_name(c) for c in (counties or []) if c and str(c).strip()]
    if not county_list:
        name_to_fips = load_name_to_fips(state_code)
        county_list = sorted(name_to_fips.keys())

    out: dict[str, dict[str, Any]] = {}
    batch_size = COI_BEHAVIOR_BATCH_SIZE
    for start in range(0, len(county_list), batch_size):
        batch = county_list[start : start + batch_size]
        sql = build_county_behavior_sql(state_code, counties=batch)
        rows = query_sql(sql, statement_timeout_sec=_coi_query_timeout_sec())
        out.update(_behavior_from_rows(rows))
    return out


def load_county_pres_pct(state_code: str) -> dict[str, dict[int, float]]:
    rows = query_sql(
        f"""
        SELECT UPPER(county_name) AS county_name, election_year, trump_pct::float AS trump_pct
        FROM reference.county_pres_results
        WHERE state_code = {_sql_literal(state_code.strip().upper())}
          AND election_year IN (2020, 2024)
        """
    )
    out: dict[str, dict[int, float]] = {}
    for row in rows:
        county = normalize_county_name(row.get("county_name") or "")
        year = int(row.get("election_year") or 0)
        out.setdefault(county, {})[year] = float(row.get("trump_pct") or 0.0)
    return out


def _union_find_components(nodes: list[str], edges: list[tuple[str, str]]) -> list[list[str]]:
    parent = {n: n for n in nodes}
    size: dict[str, int] = {n: 1 for n in nodes}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> bool:
        ra, rb = find(a), find(b)
        if ra == rb:
            return False
        if size[ra] + size[rb] > MAX_COI_COMPONENT_SIZE:
            return False
        if size[ra] < size[rb]:
            ra, rb = rb, ra
        parent[rb] = ra
        size[ra] += size[rb]
        return True

    for a, b in edges:
        if a in parent and b in parent:
            union(a, b)

    groups: dict[str, list[str]] = {}
    for n in nodes:
        groups.setdefault(find(n), []).append(n)
    return [sorted(g) for g in groups.values() if len(g) >= 2]


def _bounded_components(edges: list[dict[str, Any]]) -> list[list[str]]:
    """Merge high-scoring adjacent pairs into small COI blobs (max 6 counties)."""
    parent: dict[str, str] = {}
    size: dict[str, int] = {}

    def find(x: str) -> str:
        parent.setdefault(x, x)
        size.setdefault(x, 1)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> bool:
        ra, rb = find(a), find(b)
        if ra == rb:
            return False
        if size[ra] + size[rb] > MAX_COI_COMPONENT_SIZE:
            return False
        if size[ra] < size[rb]:
            ra, rb = rb, ra
        parent[rb] = ra
        size[ra] += size[rb]
        return True

    ranked = sorted(edges, key=lambda e: float(e.get("topScore") or 0), reverse=True)
    for edge in ranked:
        union(str(edge["a"]), str(edge["b"]))

    groups: dict[str, list[str]] = {}
    for edge in ranked:
        for node in (str(edge["a"]), str(edge["b"])):
            groups.setdefault(find(node), []).append(node)

    out: list[list[str]] = []
    seen: set[tuple[str, ...]] = set()
    for members in groups.values():
        component = sorted(set(members))
        if len(component) < 2:
            continue
        key = tuple(component)
        if key in seen:
            continue
        seen.add(key)
        out.append(component)
    out.sort(key=lambda g: (-len(g), g[0]))
    return out


def build_edges(
    *,
    fips_list: list[str],
    fips_to_name: dict[str, str],
    adjacency: dict[str, list[str]],
    behavior: dict[str, dict[str, Any]],
    pres_pct: dict[str, dict[int, float]],
) -> list[dict[str, Any]]:
    edges: list[dict[str, Any]] = []
    for fips in fips_list:
        county = fips_to_name.get(fips, "")
        if not county:
            continue
        for neighbor in adjacency.get(fips, []):
            if neighbor not in fips_list or neighbor <= fips:
                continue
            n_name = fips_to_name.get(neighbor, "")
            if not n_name:
                continue
            b_a = behavior.get(county, {})
            b_b = behavior.get(n_name, {})
            primary_corr = pearson(b_a.get("primary", []), b_b.get("primary", []))
            trump_corr = pearson(b_a.get("trump_file", []), b_b.get("trump_file", []))
            results_sim = results_similarity(pres_pct.get(county, {}), pres_pct.get(n_name, {}))

            reasons = []
            if primary_corr is not None and primary_corr >= CORR_THRESHOLD:
                reasons.append(("primary", primary_corr))
            if trump_corr is not None and trump_corr >= CORR_THRESHOLD:
                reasons.append(("trump_file", trump_corr))
            if results_sim is not None and results_sim >= RESULTS_SIM_THRESHOLD:
                reasons.append(("results", results_sim))

            if not reasons:
                continue
            reasons.sort(key=lambda x: x[1], reverse=True)
            top = reasons[0]
            edges.append(
                {
                    "a": fips,
                    "b": neighbor,
                    "aName": county,
                    "bName": n_name,
                    "primaryCorr": primary_corr,
                    "trumpFileCorr": trump_corr,
                    "resultsSim": results_sim,
                    "topSignal": top[0],
                    "topScore": round(top[1], 4),
                }
            )
    return edges


def _format_label(counties: list[str], top_signal: str, top_score: float) -> str:
    names = " + ".join(counties[:4]) + (" …" if len(counties) > 4 else "")
    signal_label = {
        "primary": "co-primary",
        "trump_file": "co-Trump file",
        "results": "Trump results",
    }.get(top_signal, top_signal)
    return f"Suggested: {names} ({signal_label} {top_score:.2f})"


def run_tier_b(state_code: str = "NC") -> CoiRunReport:
    code = state_code.strip().upper()
    require_live_state(code)
    run_id = str(uuid.uuid4())
    report = CoiRunReport(state_code=code, run_id=run_id)

    adjacency = load_adjacency(code)
    name_to_fips = load_name_to_fips(code)
    fips_to_name = {fips: name for name, fips in name_to_fips.items()}
    fips_list = sorted(adjacency.keys())

    behavior = load_county_behavior(code)
    pres_pct = load_county_pres_pct(code)
    edges = build_edges(
        fips_list=fips_list,
        fips_to_name=fips_to_name,
        adjacency=adjacency,
        behavior=behavior,
        pres_pct=pres_pct,
    )
    report.edge_count = len(edges)

    components = _bounded_components(edges)
    edge_by_pair = {(e["a"], e["b"]): e for e in edges}
    edge_by_pair.update({(e["b"], e["a"]): e for e in edges})

    for counties_fips in components:
        county_names = [fips_to_name.get(f, f) for f in counties_fips]
        best_edge = None
        for i, f_a in enumerate(counties_fips):
            for f_b in counties_fips[i + 1 :]:
                edge = edge_by_pair.get((f_a, f_b))
                if edge and (not best_edge or edge["topScore"] > best_edge["topScore"]):
                    best_edge = edge
        top_signal = best_edge["topSignal"] if best_edge else "primary"
        top_score = float(best_edge["topScore"]) if best_edge else 0.0
        suggestion_id = f"coi_{uuid.uuid4().hex[:10]}"
        label = _format_label(county_names, top_signal, top_score)
        signals = {
            "primaryCorr": best_edge.get("primaryCorr") if best_edge else None,
            "trumpFileCorr": best_edge.get("trumpFileCorr") if best_edge else None,
            "resultsSim": best_edge.get("resultsSim") if best_edge else None,
            "topSignal": top_signal,
            "topScore": top_score,
            "edges": [
                edge_by_pair.get((counties_fips[i], counties_fips[j]))
                for i in range(len(counties_fips))
                for j in range(i + 1, len(counties_fips))
                if edge_by_pair.get((counties_fips[i], counties_fips[j]))
            ],
        }
        item = {
            "suggestionId": suggestion_id,
            "stateCode": code,
            "counties": county_names,
            "countyFips": counties_fips,
            "label": label,
            "signals": signals,
        }
        report.suggestions.append(item)

    report.notes.append(f"{len(report.suggestions)} components from {len(edges)} edges")
    return report


def persist_tier_b_run(report: CoiRunReport) -> dict[str, Any]:
    execute_sql(
        f"DELETE FROM staff_ops.coi_tier_b_suggestions "
        f"WHERE state_code = {_sql_literal(report.state_code)} AND status = 'pending'"
    )
    for item in report.suggestions:
        execute_sql(
            f"""
            INSERT INTO staff_ops.coi_tier_b_suggestions (
              suggestion_id, state_code, counties, county_fips, label, signals_json, status, run_id
            ) VALUES (
              {_sql_literal(item['suggestionId'])},
              {_sql_literal(item['stateCode'])},
              {_sql_text_array(item['counties'])},
              {_sql_text_array(item['countyFips'])},
              {_sql_literal(item['label'])},
              {_sql_json(item['signals'])},
              'pending',
              {_sql_literal(report.run_id)}
            )
            """
        )
    return {
        "ok": True,
        "runId": report.run_id,
        "suggestionCount": len(report.suggestions),
        "edgeCount": report.edge_count,
    }


def list_suggestions(state_code: str, *, status: str = "pending") -> list[dict[str, Any]]:
    rows = query_sql(
        f"""
        SELECT suggestion_id, state_code, counties, county_fips, label, signals_json, status,
               reviewed_by, reviewed_at, created_at, run_id
        FROM staff_ops.coi_tier_b_suggestions
        WHERE state_code = {_sql_literal(state_code.strip().upper())}
          AND status = {_sql_literal(status)}
        ORDER BY created_at DESC
        LIMIT 200
        """
    )
    return [_format_suggestion_row(r) for r in rows]


def _format_suggestion_row(row: dict[str, Any]) -> dict[str, Any]:
    signals = row.get("signals_json")
    if isinstance(signals, str):
        signals = json.loads(signals)
    return {
        "suggestionId": row.get("suggestion_id"),
        "stateCode": row.get("state_code"),
        "counties": row.get("counties") or [],
        "countyFips": row.get("county_fips") or [],
        "label": row.get("label"),
        "signals": signals or {},
        "status": row.get("status"),
        "reviewedBy": row.get("reviewed_by"),
        "reviewedAt": row.get("reviewed_at"),
        "createdAt": row.get("created_at"),
        "runId": row.get("run_id"),
    }