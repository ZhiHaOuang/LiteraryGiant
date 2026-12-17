import unittest

from bs4 import BeautifulSoup

from fetcher.adapters import DaishuzwAdapter, IbiqugeAdapter, IxdzsAdapter, PartoAdapter, XxsyAdapter
from fetcher.adapters.listing import clean_title


class ListingTests(unittest.TestCase):
    def test_title_suffix_rules_are_site_specific(self):
        title = "《最新章节书名》(作者)"
        self.assertEqual(clean_title(title, ["最新章节"]), "书名")
        self.assertEqual(clean_title(title, ["最新章节"], end_only=True), "最新章节书名")

    def test_match_raw_href_or_resolved_path_before_deduplication(self):
        soup = BeautifulSoup("""
            <a href="12/">数字路径</a><a href="/12/">重复路径</a>
            <a href="/read/2/">短</a><a href="https://example.org/read/2/">有效标题</a>
            <a href="/read/2/">重复标题</a><a href="/read/2/p1.html">章节链接</a>
        """, "html.parser")
        root = "https://example.org/"
        self.assertEqual(IbiqugeAdapter().extract_book_list(soup, root),
                         [{"title": "数字路径", "url": root + "12/"}])
        self.assertEqual(IxdzsAdapter().extract_book_list(soup, root),
                         [{"title": "有效标题", "url": root + "read/2/"}])

    def test_unavailable_sites_keep_detection_and_errors(self):
        for adapter, path, reason in [(DaishuzwAdapter(), "/daishu/2.html", "Cloudflare challenge page"),
                                      (PartoAdapter(), "", "Dead site"),
                                      (XxsyAdapter(), "/book/3/", "Site times out")]:
            self.assertEqual(adapter.is_index_url(path), bool(path))
            self.assertEqual(adapter.extract_book_list(None, path), [])
            for method in [adapter.extract_title, adapter.extract_content, adapter.extract_chapter_list]:
                with self.assertRaisesRegex(NotImplementedError, reason):
                    method(None, path)
