"""Adapter for m.parto.cn.

Status: **STUB** — site returns only 39 bytes. Likely dead or requires
mobile-specific headers / JavaScript.
"""

from __future__ import annotations

from .base import UnavailableAdapter


class PartoAdapter(UnavailableAdapter):
    """STUB — m.parto.cn (dead/minimal response)."""
    domain = "m.parto.cn"
    reason = "Dead site"
