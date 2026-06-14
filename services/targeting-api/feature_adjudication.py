"""Normalize segment feature/election rules — collapse redundancy, detect impossibilities."""
from __future__ import annotations

import copy
from typing import Any

PRIMARY_FIGHTER_THRESHOLD = 4 / 6

PROPENSITY_FIELDS = frozenset({"primaryFighter", "primaryPropensityRaw"})


def _rule_field(rule: dict[str, Any]) -> str:
    return str(rule.get("field") or "").strip()


def _rule_op(rule: dict[str, Any]) -> str:
    return str(rule.get("op") or "").strip().lower()


def _rule_value(rule: dict[str, Any]) -> float | int | bool | None:
    return rule.get("value")


def _effective_propensity_floor(rules: list[dict[str, Any]]) -> tuple[float | None, bool]:
    """Return (min primaryPropensityRaw gte threshold, primaryFighter flag)."""
    floor: float | None = None
    fighter = False
    for rule in rules:
        field = _rule_field(rule)
        op = _rule_op(rule)
        value = _rule_value(rule)
        if field == "primaryFighter" and op == "eq" and int(value or 0) == 1:
            fighter = True
            floor = max(floor or 0.0, PRIMARY_FIGHTER_THRESHOLD)
        elif field == "primaryPropensityRaw" and op in {"gte", "gt"} and value is not None:
            threshold = float(value)
            if op == "gt":
                threshold += 1e-9
            floor = max(floor or 0.0, threshold)
    return floor, fighter


def _merge_threshold_rules(
    rules: list[dict[str, Any]], field: str
) -> tuple[list[dict[str, Any]], list[str]]:
    """Collapse multiple gte/gt on one numeric field to strictest threshold."""
    notes: list[str] = []
    gte_rules = [r for r in rules if _rule_field(r) == field and _rule_op(r) in {"gte", "gt"}]
    lte_rules = [r for r in rules if _rule_field(r) == field and _rule_op(r) in {"lte", "lt"}]
    other = [r for r in rules if _rule_field(r) != field]

    if len(gte_rules) > 1:
        best = max(float(_rule_value(r) or 0) for r in gte_rules)
        notes.append(f"Merged {len(gte_rules)} {field} minimum thresholds → ≥ {best:.3f}")
        gte_rules = [{"field": field, "op": "gte", "value": best}]

    if gte_rules and lte_rules:
        min_v = float(_rule_value(gte_rules[0]) or 0)
        max_v = float(_rule_value(lte_rules[0]) or 0)
        if min_v > max_v:
            raise ValueError(
                f"Impossible {field} range: minimum {min_v:.3f} exceeds maximum {max_v:.3f}"
            )

    return other + gte_rules + lte_rules, notes


def adjudicate_features(features: dict[str, Any] | None) -> tuple[dict[str, Any], list[str]]:
    if not features:
        return {"all": [], "any": [], "none": []}, []

    notes: list[str] = []
    out = {
        "all": [dict(r) for r in features.get("all") or []],
        "any": [dict(r) for r in features.get("any") or []],
        "none": [dict(r) for r in features.get("none") or []],
    }

    all_rules = out["all"]
    if not all_rules:
        return out, notes

    floor, fighter = _effective_propensity_floor(all_rules)
    propensity_rules = [r for r in all_rules if _rule_field(r) in PROPENSITY_FIELDS]
    non_propensity = [r for r in all_rules if _rule_field(r) not in PROPENSITY_FIELDS]

    if len(propensity_rules) > 1 and floor is not None:
        dropped = len(propensity_rules)
        if fighter and floor >= PRIMARY_FIGHTER_THRESHOLD - 1e-9:
            all_rules = non_propensity + [{"field": "primaryFighter", "op": "eq", "value": 1}]
            notes.append(
                f"Propensity bands adjudicated: {dropped} overlapping rules → Primary fighter "
                f"(≥ {int(PRIMARY_FIGHTER_THRESHOLD * 6)}/6 modeled primaries)"
            )
        else:
            all_rules = non_propensity + [
                {"field": "primaryPropensityRaw", "op": "gte", "value": round(floor, 6)}
            ]
            notes.append(
                f"Propensity bands adjudicated: {dropped} overlapping rules → "
                f"primary propensity ≥ {floor * 100:.0f}%"
            )
    elif len(propensity_rules) == 1:
        all_rules = non_propensity + propensity_rules

    for field in ("gopLoyaltyComposite", "trumpGeneralLoyalty", "trump2024BallotRepShare", "effectivePropensity"):
        merged, field_notes = _merge_threshold_rules(all_rules, field)
        if field_notes:
            all_rules = merged
            notes.extend(field_notes)

    out["all"] = all_rules
    return out, notes


def _election_key(rule: dict[str, Any]) -> str:
    return str(rule.get("electionDesc") or "").strip()


def adjudicate_elections(elections: dict[str, Any] | None) -> tuple[dict[str, Any], list[str]]:
    if not elections:
        return {"all": [], "any": [], "none": []}, []

    notes: list[str] = []
    out = {
        "all": [dict(r) for r in elections.get("all") or []],
        "any": [dict(r) for r in elections.get("any") or []],
        "none": [dict(r) for r in elections.get("none") or []],
    }

    seen: dict[str, dict[str, Any]] = {}
    deduped: list[dict[str, Any]] = []
    for rule in out["all"]:
        key = _election_key(rule)
        if not key:
            continue
        if key in seen:
            notes.append(f"Duplicate election rule dropped: {key}")
            continue
        seen[key] = rule
        deduped.append(rule)
    out["all"] = deduped

    n = len(deduped)
    if n > 1:
        notes.append(f"Election criteria: voter must match all {n} selected elections (AND)")

    return out, notes


def prepare_filter(filter_doc: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Return adjudicated filter copy + human-readable notes for Studio."""
    doc = copy.deepcopy(filter_doc)
    notes: list[str] = []

    features = doc.get("features") or {}
    adj_features, feature_notes = adjudicate_features(features)
    doc["features"] = adj_features
    notes.extend(feature_notes)

    elections = doc.get("elections") or {}
    adj_elections, election_notes = adjudicate_elections(elections)
    doc["elections"] = adj_elections
    notes.extend(election_notes)

    return doc, notes