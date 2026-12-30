#!/usr/bin/env python3
"""Unit tests for the repository PII-literal scan.

Genuine-looking PII fixtures are assembled at runtime so this file itself does
not introduce email, phone, or postcode literals into the tracked repository.
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import randa_audit  # noqa: E402

PERSONAL_EMAIL = "billing@" + "customer-mailbox.co.uk"
UK_MOBILE = "07700" + " " + "900123"
UK_MOBILE_INTL = "+44 " + "7700 " + "900123"
UK_POSTCODE = "AA1A" + " " + "1AA"
UK_POSTCODE_COMPACT = "A1" + "1AA"
HEX_LIKE_POSTCODE = "D934" + "BA"


class PiiLiteralScanTests(unittest.TestCase):
    def hits(self, text, rel="fixture.txt"):
        return randa_audit.pii_hits_in_text(rel, text)

    def test_css_hex_colours_are_not_treated_as_uk_postcodes(self):
        css = "box-shadow:5px 5px 0 #d934ba;color:#f3d9ff;border:2px solid #c870ff;"
        self.assertEqual(self.hits(css, "index.html"), [])

    def test_example_test_placeholder_emails_are_ignored(self):
        text = "email: buyer@example.test and user@example.test"
        self.assertEqual(self.hits(text, "tests/account-auth.test.cjs"), [])

    def test_example_com_placeholder_emails_are_ignored(self):
        self.assertEqual(self.hits('placeholder="you@example.com"'), [])

    def test_reserved_documentation_domains_are_ignored(self):
        text = "a@demo.example b@mailbox.invalid c@host.localhost"
        self.assertEqual(self.hits(text), [])

    def test_real_looking_personal_email_is_flagged(self):
        hits = self.hits("Contact " + PERSONAL_EMAIL + " for invoices")
        self.assertEqual(hits, ["email literal in fixture.txt"])

    def test_uk_mobile_number_is_flagged(self):
        hits = self.hits("Call " + UK_MOBILE + " for support")
        self.assertEqual(hits, ["UK phone-like literal in fixture.txt"])

    def test_uk_mobile_number_with_country_code_is_flagged(self):
        hits = self.hits("Call " + UK_MOBILE_INTL + " for support")
        self.assertEqual(hits, ["UK phone-like literal in fixture.txt"])

    def test_uk_postcode_is_flagged(self):
        hits = self.hits("Deliver to " + UK_POSTCODE)
        self.assertEqual(hits, ["UK postcode-like literal in fixture.txt"])

    def test_compact_uk_postcode_is_flagged(self):
        hits = self.hits("Deliver to " + UK_POSTCODE_COMPACT)
        self.assertEqual(hits, ["UK postcode-like literal in fixture.txt"])

    def test_hex_like_token_without_hash_is_still_flagged_as_postcode(self):
        hits = self.hits("code " + HEX_LIKE_POSTCODE)
        self.assertEqual(hits, ["UK postcode-like literal in fixture.txt"])

    def test_css_hex_colour_does_not_hide_a_real_postcode(self):
        hits = self.hits("color:#d934ba; postcode " + UK_POSTCODE)
        self.assertEqual(hits, ["UK postcode-like literal in fixture.txt"])

    def test_css_hex_colour_does_not_hide_a_real_email(self):
        hits = self.hits("color:#d934ba; email " + PERSONAL_EMAIL)
        self.assertEqual(hits, ["email literal in fixture.txt"])

    def test_current_repository_has_no_unexpected_pii_literals(self):
        results = []
        randa_audit.check_pii_literals(results)
        name, ok, detail = results[0]
        self.assertEqual(name, "Repository PII-literal scan")
        self.assertTrue(ok, detail)


if __name__ == "__main__":
    unittest.main()
