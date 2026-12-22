"""The readable report table: linked by the hash of its content, and off until the site turns it on.

bench --site <test site> run-tests --app erp_enhancements --module erp_enhancements.tests.test_report_view
"""

import csv
import hashlib
import re

import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase

from erp_enhancements import hooks
from erp_enhancements.boot import SETTINGS, extend_bootinfo
from erp_enhancements.tests import guard

SCRIPT = frappe.get_app_path("erp_enhancements", "public", "js", "report_view.js")


class TestScript(UnitTestCase):
	def test_linked_with_the_hash_of_its_content(self):
		with open(SCRIPT, "rb") as f:
			version = hashlib.md5(f.read(), usedforsecurity=False).hexdigest()[:10]
		self.assertEqual(hooks.app_include_js, f"/assets/erp_enhancements/js/report_view.js?v={version}")

	def test_every_text_is_translated(self):
		with open(SCRIPT, encoding="utf-8") as f:
			texts = set(re.findall(r'__\("([^"]+)"', f.read()))
		with open(frappe.get_app_path("erp_enhancements", "translations", "ar.csv"), encoding="utf-8", newline="") as f:
			mine = {row[0] for row in csv.reader(f) if row}
		meta = frappe.get_meta(SETTINGS)
		texts |= {meta.name} | {df.label for df in meta.fields if df.fieldtype == "Check"} | {df.description for df in meta.fields if df.description}
		# "Apply" is Frappe's own.
		self.assertEqual(sorted(texts - mine - {"Apply"}), [])


class TestSetting(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		guard()

	def boot(self):
		info = frappe._dict()
		extend_bootinfo(info)
		return info.erp_enhancements

	def test_off_until_turned_on(self):
		self.assertEqual(frappe.get_meta(SETTINGS).get_field("readable_report_tables").default, "0")
		before = frappe.db.get_single_value(SETTINGS, "readable_report_tables")
		self.addCleanup(frappe.db.set_single_value, SETTINGS, "readable_report_tables", before)
		frappe.db.set_single_value(SETTINGS, "readable_report_tables", 0)
		self.assertEqual(self.boot(), {"report_view": 0})
		frappe.db.set_single_value(SETTINGS, "readable_report_tables", 1)
		self.assertEqual(self.boot(), {"report_view": 1})
