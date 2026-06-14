"""PR-12: NC modeled elections and GOP loyalty weights (from Aurora file inspection)."""

from __future__ import annotations

# Modeled partisan primaries present in statewide ncvhis mirror (6). March 2016 presidential
# primary is NOT in current file — see methodology footnote.
MODELED_PRIMARIES: tuple[str, ...] = (
    "06/07/2016 CONGRESSIONAL PRIMARY",
    "05/08/2018 PRIMARY",
    "03/03/2020 PRIMARY",
    "05/17/2022 PRIMARY",
    "03/05/2024 PRIMARY",
    "03/03/2026 PRIMARY",
)

TRUMP_GENERALS: tuple[str, ...] = (
    "11/08/2016 GENERAL",
    "11/03/2020 GENERAL",
    "11/05/2024 GENERAL",
)

OTHER_GENERALS: tuple[str, ...] = (
    "11/06/2018 GENERAL",
    "11/08/2022 GENERAL",
)

ALL_GENERALS: tuple[str, ...] = TRUMP_GENERALS + OTHER_GENERALS

# Studio / donor UI: even-year modeled primaries + statewide generals only.
# Excludes municipal, runoff, special, and second-primary rows in raw history.
STUDIO_PRIMARY_ELECTIONS: tuple[str, ...] = tuple(reversed(MODELED_PRIMARIES))
STUDIO_GENERAL_ELECTIONS: tuple[str, ...] = tuple(reversed(ALL_GENERALS))
STUDIO_ELECTIONS: tuple[str, ...] = STUDIO_PRIMARY_ELECTIONS + STUDIO_GENERAL_ELECTIONS

# Deferred for future model tuning (not permanent exclusion):
# SECOND PRIMARY, specials, municipals, 09/10/2019 PRIMARY, etc.

LOYALTY_W_PRIMARY = 50.0 / 99.0
LOYALTY_W_TRUMP = 33.0 / 99.0
LOYALTY_W_GENERAL = 16.0 / 99.0

REP_REG_REP = 2.0
REP_REG_UNA = 1.0
REP_REG_DEM = 0.05
REP_REG_OTHER = 0.3

GENERAL_UPLIFT_THRESHOLD = 0.6  # 3/5 generals
GENERAL_UPLIFT_SCALE = 0.35
CROSS_PRIMARY_PENALTY_CAP = 0.25