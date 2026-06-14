"""PR-21b: County presidential results ingest (MEDSL + Wikipedia adjudication).

Trump general elections 2020 and 2024 only — for Tier B COI algorithm input.
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from aurora_features import aurora_config
from staff_ops import _sql_json, execute_sql, query_sql

MEDSL_DOI = "10.7910/DVN/VOQCHQ"
MEDSL_CITATION_URL = f"https://doi.org/{MEDSL_DOI}"
ELECTION_YEARS = (2020, 2024)
TRUMP_RE = re.compile(r"TRUMP", re.I)
REP_PARTY_RE = re.compile(r"^(rep|republican|r)$", re.I)
WIKI_PAGE_BY_YEAR: dict[int, str] = {
    2020: "2020_United_States_presidential_election_in_North_Carolina",
    2024: "2024_United_States_presidential_election_in_North_Carolina",
}


@dataclass
class CountyPresRow:
    state_code: str
    county_fips: str
    county_name: str
    election_year: int
    trump_votes: int
    total_votes: int
    trump_pct: float
    data_source: str
    source_doi: str | None = None
    source_url: str | None = None
    adjudication_note: str | None = None


@dataclass
class IngestReport:
    state_code: str
    rows: list[CountyPresRow] = field(default_factory=list)
    county_conflicts: dict[str, Any] = field(default_factory=dict)
    wikipedia_fallback_rows: int = 0
    medsl_file_sha256: str | None = None
    notes: list[str] = field(default_factory=list)


def normalize_county_name(name: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (name or "").upper())


def normalize_fips(state_po: str, raw_fips: str | int) -> str:
    state_po = (state_po or "").strip().upper()
    digits = re.sub(r"\D", "", str(raw_fips))
    if len(digits) == 5:
        return digits
    if len(digits) == 3:
        prefix = {"NC": "37", "AL": "01"}.get(state_po, "")
        if not prefix:
            raise ValueError(f"Cannot normalize 3-digit FIPS without state map: {state_po} {raw_fips}")
        return f"{prefix}{digits.zfill(3)}"
    if len(digits) == 4:
        return f"0{digits}"
    raise ValueError(f"Unrecognized FIPS format: {raw_fips}")


def is_trump_republican(candidate: str, party: str) -> bool:
    return bool(TRUMP_RE.search(candidate or "")) and bool(REP_PARTY_RE.match((party or "").strip()))


def _row_state_po(row: dict[str, str], code: str) -> str | None:
    state_po = (row.get("state_po") or "").strip().upper()
    if state_po == code:
        return code
    state_name = (row.get("state") or "").strip().upper()
    if state_name == _state_name_for_code(code):
        return code
    if state_po and len(state_po) == 2 and state_po != code:
        return None
    return None


def _is_president_office(office: str) -> bool:
    normalized = re.sub(r"[^A-Z]", "", (office or "").upper())
    return "PRESIDENT" in normalized


def _row_county_name(row: dict[str, str]) -> str:
    return (row.get("county_name") or row.get("county") or "").strip()


def _row_county_fips(row: dict[str, str], state_po: str) -> str:
    return normalize_fips(state_po, row.get("county_fips") or row.get("FIPS") or row.get("fips") or "")


def load_expected_counties(state_code: str, repo_root: Path | None = None) -> set[str]:
    """Expected county names from live-state JSON (NC: nc-counties-by-cd.json)."""
    code = state_code.strip().upper()
    root = repo_root or Path(__file__).resolve().parents[2]
    if code == "NC":
        path = root / "data" / "nc-counties-by-cd.json"
        payload = json.loads(path.read_text(encoding="utf-8"))
        names: set[str] = set()
        for counties in (payload.get("countiesByCd") or {}).values():
            for county in counties:
                names.add(normalize_county_name(county))
        return names
    raise ValueError(f"No expected-county registry for state {code} — add data/{{state}}-counties.json first")


def build_county_fips_index(path: Path, *, state_code: str) -> dict[str, str]:
    """Map normalized county name -> 5-digit FIPS from any MEDSL row for the state."""
    code = state_code.strip().upper()
    index: dict[str, str] = {}
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle, delimiter="\t" if path.suffix.lower() == ".tab" else ",")
        for row in reader:
            state_po = _row_state_po(row, code)
            if not state_po:
                continue
            county_name = _row_county_name(row)
            if not county_name:
                continue
            try:
                fips = _row_county_fips(row, state_po)
            except ValueError:
                continue
            index[normalize_county_name(county_name)] = fips
    return index


def parse_medsl_file(
    path: Path,
    *,
    state_code: str,
    years: tuple[int, ...] = ELECTION_YEARS,
) -> dict[tuple[str, int], CountyPresRow]:
    """Parse MEDSL countypres TSV/CSV; return keyed by (county_fips, election_year).

    2024+ MEDSL CSV uses county_name/county_fips and may split votes by mode —
    Trump votes are summed per county-year; totalvotes is the county-wide total.
    """
    code = state_code.strip().upper()
    accum: dict[tuple[str, int], dict[str, Any]] = {}
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle, delimiter="\t" if path.suffix.lower() == ".tab" else ",")
        for row in reader:
            try:
                year = int(row.get("year") or 0)
            except ValueError:
                continue
            if year not in years:
                continue
            state_po = _row_state_po(row, code)
            if not state_po:
                continue
            if not _is_president_office(row.get("office") or ""):
                continue
            if not is_trump_republican(row.get("candidate") or "", row.get("party") or ""):
                continue
            county_name = _row_county_name(row)
            if not county_name:
                continue
            try:
                fips = _row_county_fips(row, state_po)
            except ValueError:
                continue
            trump_votes = int(float(row.get("candidatevotes") or 0))
            total_votes = int(float(row.get("totalvotes") or 0))
            if total_votes <= 0:
                continue
            key = (fips, year)
            bucket = accum.setdefault(
                key,
                {
                    "county_name": county_name,
                    "trump_votes": 0,
                    "total_votes": 0,
                },
            )
            bucket["trump_votes"] += trump_votes
            bucket["total_votes"] = max(bucket["total_votes"], total_votes)
            bucket["county_name"] = county_name

    keyed: dict[tuple[str, int], CountyPresRow] = {}
    for (fips, year), bucket in accum.items():
        total_votes = int(bucket["total_votes"])
        trump_votes = int(bucket["trump_votes"])
        if total_votes <= 0 or trump_votes < 0:
            continue
        keyed[(fips, year)] = CountyPresRow(
            state_code=code,
            county_fips=fips,
            county_name=str(bucket["county_name"]),
            election_year=year,
            trump_votes=trump_votes,
            total_votes=total_votes,
            trump_pct=round(trump_votes / total_votes, 6),
            data_source="medsl",
            source_doi=MEDSL_DOI,
            source_url=MEDSL_CITATION_URL,
        )
    return keyed


def _state_name_for_code(code: str) -> str:
    return {"NC": "NORTH CAROLINA"}.get(code.upper(), "")


def diff_county_sets(
    medsl_rows: dict[tuple[str, int], CountyPresRow],
    expected: set[str],
    *,
    year: int,
) -> dict[str, list[str]]:
    medsl_names = {
        normalize_county_name(row.county_name)
        for (fips, y), row in medsl_rows.items()
        if y == year
    }
    missing = sorted(expected - medsl_names)
    extra = sorted(medsl_names - expected)
    out: dict[str, list[str]] = {}
    if missing:
        out["missing_from_medsl"] = missing
    if extra:
        out["extra_in_medsl"] = extra
    return out


def _fetch_wikipedia_wikitext(page_title: str) -> str:
    params = urllib.parse.urlencode(
        {
            "action": "parse",
            "page": page_title,
            "prop": "wikitext",
            "format": "json",
        }
    )
    url = f"https://en.wikipedia.org/w/api.php?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "RINX-PAC/1.0 (reference ingest; contact: ops@rinx.win)"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    return payload["parse"]["wikitext"]["*"]


def parse_wikipedia_nc_county_trump(wikitext: str) -> dict[str, dict[str, Any]]:
    """Best-effort parse of county result rows from NC Wikipedia election page wikitext."""
    by_county: dict[str, dict[str, Any]] = {}
    row_re = re.compile(
        r"^\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|",
        re.M,
    )
    for match in row_re.finditer(wikitext):
        county_raw, trump_cell, _, total_cell = match.groups()
        county_key = normalize_county_name(county_raw)
        if not county_key or county_key in {"COUNTY", "TOTAL"}:
            continue
        trump_votes = _parse_int_cell(trump_cell)
        total_votes = _parse_int_cell(total_cell)
        if trump_votes is None or total_votes is None or total_votes <= 0:
            continue
        by_county[county_key] = {
            "county_name": county_raw.strip(),
            "trump_votes": trump_votes,
            "total_votes": total_votes,
            "trump_pct": round(trump_votes / total_votes, 6),
        }
    return by_county


def _parse_int_cell(cell: str) -> int | None:
    digits = re.sub(r"[^\d]", "", cell or "")
    return int(digits) if digits else None


def apply_wikipedia_adjudication(
    medsl_rows: dict[tuple[str, int], CountyPresRow],
    *,
    state_code: str,
    expected_counties: set[str],
    county_fips_index: dict[str, str] | None = None,
    years: tuple[int, ...] = ELECTION_YEARS,
) -> IngestReport:
    code = state_code.strip().upper()
    report = IngestReport(state_code=code)
    conflicts: dict[str, Any] = {}

    for year in years:
        year_conflicts = diff_county_sets(medsl_rows, expected_counties, year=year)
        if year_conflicts:
            conflicts[str(year)] = year_conflicts

        if code != "NC":
            report.notes.append(f"Wikipedia adjudication not implemented for {code} yet")
            continue

        page = WIKI_PAGE_BY_YEAR.get(year)
        if not page:
            continue

        missing = year_conflicts.get("missing_from_medsl") or []
        if not missing and not year_conflicts.get("extra_in_medsl"):
            continue

        try:
            wikitext = _fetch_wikipedia_wikitext(page)
            wiki_rows = parse_wikipedia_nc_county_trump(wikitext)
            wiki_url = f"https://en.wikipedia.org/wiki/{page}"
        except Exception as exc:
            conflicts.setdefault(str(year), {})["wikipedia_error"] = str(exc)
            continue

        for county_key in missing:
            wiki = wiki_rows.get(county_key)
            if not wiki:
                continue
            fips = _lookup_fips_by_county_name(county_key, medsl_rows, year, county_fips_index)
            if not fips:
                conflicts.setdefault(str(year), {}).setdefault("wikipedia_no_fips", []).append(county_key)
                continue
            row = CountyPresRow(
                state_code=code,
                county_fips=fips,
                county_name=wiki["county_name"],
                election_year=year,
                trump_votes=int(wiki["trump_votes"]),
                total_votes=int(wiki["total_votes"]),
                trump_pct=float(wiki["trump_pct"]),
                data_source="wikipedia_adjudicated",
                source_url=wiki_url,
                adjudication_note="Filled missing MEDSL county via Wikipedia adjudication",
            )
            medsl_rows[(fips, year)] = row
            report.wikipedia_fallback_rows += 1

    report.county_conflicts = conflicts
    report.rows = sorted(medsl_rows.values(), key=lambda r: (r.election_year, r.county_fips))
    return report


def _lookup_fips_by_county_name(
    county_key: str,
    medsl_rows: dict[tuple[str, int], CountyPresRow],
    year: int,
    county_fips_index: dict[str, str] | None,
) -> str | None:
    for (fips, y), row in medsl_rows.items():
        if y == year and normalize_county_name(row.county_name) == county_key:
            return fips
    if county_fips_index:
        return county_fips_index.get(county_key)
    return None


def ingest_state_from_medsl(
    path: Path,
    *,
    state_code: str = "NC",
    repo_root: Path | None = None,
    use_wikipedia: bool = True,
) -> IngestReport:
    code = state_code.strip().upper()
    expected = load_expected_counties(code, repo_root=repo_root)
    medsl_rows = parse_medsl_file(path, state_code=code)
    fips_index = build_county_fips_index(path, state_code=code)
    report = IngestReport(state_code=code, medsl_file_sha256=_sha256_file(path))

    if use_wikipedia:
        report = apply_wikipedia_adjudication(
            medsl_rows,
            state_code=code,
            expected_counties=expected,
            county_fips_index=fips_index,
        )
        report.medsl_file_sha256 = _sha256_file(path)
    else:
        report.rows = sorted(medsl_rows.values(), key=lambda r: (r.election_year, r.county_fips))
        for year in ELECTION_YEARS:
            year_conflicts = diff_county_sets(medsl_rows, expected, year=year)
            if year_conflicts:
                report.county_conflicts[str(year)] = year_conflicts

    report.notes.append(f"Parsed {len(report.rows)} county-year Trump rows for {code}")
    return report


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def upsert_rows(report: IngestReport, *, medsl_file_path: str | None = None) -> dict[str, Any]:
    cfg = aurora_config()
    if not cfg.get("cluster_arn") or not cfg.get("secret_arn"):
        raise RuntimeError("Aurora not configured — cannot upsert county pres results")

    run_id_rows = query_sql("SELECT gen_random_uuid()::text AS id")
    run_id = run_id_rows[0]["id"] if run_id_rows else None

    upserted = 0
    for row in report.rows:
        sql = f"""
        INSERT INTO reference.county_pres_results (
          state_code, county_fips, county_name, election_year,
          trump_votes, total_votes, trump_pct, data_source,
          source_doi, source_url, adjudication_note
        ) VALUES (
          {_sql_literal(row.state_code)},
          {_sql_literal(row.county_fips)},
          {_sql_literal(row.county_name)},
          {row.election_year},
          {row.trump_votes},
          {row.total_votes},
          {row.trump_pct},
          {_sql_literal(row.data_source)},
          {_sql_literal(row.source_doi)},
          {_sql_literal(row.source_url)},
          {_sql_literal(row.adjudication_note)}
        )
        ON CONFLICT (state_code, county_fips, election_year) DO UPDATE SET
          county_name = EXCLUDED.county_name,
          trump_votes = EXCLUDED.trump_votes,
          total_votes = EXCLUDED.total_votes,
          trump_pct = EXCLUDED.trump_pct,
          data_source = EXCLUDED.data_source,
          source_doi = EXCLUDED.source_doi,
          source_url = EXCLUDED.source_url,
          adjudication_note = EXCLUDED.adjudication_note,
          ingested_at = now()
        """
        execute_sql(sql)
        upserted += 1

    audit_sql = f"""
    INSERT INTO reference.county_pres_ingest_runs (
      run_id, state_code, election_years, medsl_file_path, medsl_file_sha256,
      rows_upserted, wikipedia_fallback_rows, county_conflicts, notes
    ) VALUES (
      {_sql_literal(run_id)},
      {_sql_literal(report.state_code)},
      ARRAY[2020, 2024]::smallint[],
      {_sql_literal(medsl_file_path)},
      {_sql_literal(report.medsl_file_sha256)},
      {upserted},
      {report.wikipedia_fallback_rows},
      {_sql_json(report.county_conflicts or {})},
      {_sql_literal("; ".join(report.notes) if report.notes else None)}
    )
    """
    execute_sql(audit_sql)
    return {
        "ok": True,
        "runId": run_id,
        "rowsUpserted": upserted,
        "wikipediaFallbackRows": report.wikipedia_fallback_rows,
        "countyConflicts": report.county_conflicts,
    }


def export_json(report: IngestReport) -> dict[str, Any]:
    return {
        "ok": True,
        "state": report.state_code,
        "electionYears": list(ELECTION_YEARS),
        "rowCount": len(report.rows),
        "wikipediaFallbackRows": report.wikipedia_fallback_rows,
        "countyConflicts": report.county_conflicts,
        "medslFileSha256": report.medsl_file_sha256,
        "notes": report.notes,
        "rows": [
            {
                "stateCode": r.state_code,
                "countyFips": r.county_fips,
                "countyName": r.county_name,
                "electionYear": r.election_year,
                "trumpVotes": r.trump_votes,
                "totalVotes": r.total_votes,
                "trumpPct": r.trump_pct,
                "dataSource": r.data_source,
                "sourceDoi": r.source_doi,
                "sourceUrl": r.source_url,
                "adjudicationNote": r.adjudication_note,
            }
            for r in report.rows
        ],
    }