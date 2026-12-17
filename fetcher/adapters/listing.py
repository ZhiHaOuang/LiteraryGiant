"""Site-independent operations on book titles and listing pages."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup


def clean_title(title: str, suffixes: Iterable[str] = (), *, end_only: bool = False) -> str:
    title = re.sub(r"[（(][^)）]*[)）]$", "", title).strip()
    for suffix in suffixes:
        if not end_only:
            title = title.replace(suffix, "").strip()
        elif title.endswith(suffix):
            title = title[:-len(suffix)].strip()
    if title.startswith("《") and title.endswith("》"):
        title = title[1:-1]
    return title.strip()


def _book_links(soup: BeautifulSoup, resolve: Callable[[str], str | None]) -> list[dict]:
    """Keep the first meaningful title for each URL, in page order."""
    books = []
    seen = set()
    for link in soup.find_all("a", href=True):
        url = resolve(link["href"])
        if not url or url in seen:
            continue
        title = link.get_text(strip=True)
        if len(title) >= 2:
            books.append({"title": title, "url": url})
            seen.add(url)
    return books


def books_by_href(soup: BeautifulSoup, base_url: str, matches: Callable[[str], object]) -> list[dict]:
    def resolve(href: str) -> str | None:
        href = href.strip()
        return urljoin(base_url, href) if href and matches(href) else None

    return _book_links(soup, resolve)


def books_by_path(soup: BeautifulSoup, base_url: str, pattern: re.Pattern[str], *, strip_href: bool = False) -> list[dict]:
    def resolve(href: str) -> str | None:
        if strip_href:
            href = href.strip()
            if not href:
                return None
        url = urljoin(base_url, href)
        return url if pattern.search(urlparse(url).path) else None

    return _book_links(soup, resolve)
