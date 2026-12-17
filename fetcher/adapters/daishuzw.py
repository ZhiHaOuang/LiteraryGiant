"""Adapter for 袋鼠小说 (www.daishuzw.com).

Status: **STUB** — site returns Cloudflare challenge page ("Just a moment...").
Cannot bypass without JavaScript execution.
"""

from __future__ import annotations

import re

from .base import UnavailableAdapter


class DaishuzwAdapter(UnavailableAdapter):
    """STUB — www.daishuzw.com (Cloudflare challenge)."""
    domain = "www.daishuzw.com"

    _INDEX_RE = re.compile(r"^/daishu/(\d+)\.html?$")
    reason = "Cloudflare challenge page"
