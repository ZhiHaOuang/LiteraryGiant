"""Adapter for 潇湘书院 (www.xxsy.net).

Status: **STUB** — site times out consistently. May be geo-blocked or
require specific cookies/authentication.
"""

from __future__ import annotations

import re

from .base import UnavailableAdapter


class XxsyAdapter(UnavailableAdapter):
    """STUB — www.xxsy.net (timeout)."""
    domain = "www.xxsy.net"

    _INDEX_RE = re.compile(r"^/book/(\d+)/?$")
    reason = "Site times out"
