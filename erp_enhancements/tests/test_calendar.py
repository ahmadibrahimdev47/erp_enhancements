"""The calendar right to left in Arabic: on where nobody turned it off, linked by the hash of its content.

bench --site <test site> run-tests --app erp_enhancements --module erp_enhancements.tests.test_calendar
"""

import hashlib

import frappe
from frappe.tests import IntegrationTestCase

from erp_enhancements import hooks
from erp_enhancements.boot import SETTINGS, extend_bootinfo
from erp_enhancements.setup.install import set_new_settings
from erp_enhancements.tests import guard

FIELD = "rtl_calendar"


class TestCalendar(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		guard()

	def setUp(self):
		self.saved = frappe.db.get_singles_dict(SETTINGS).get(FIELD)

	def tearDown(self):
		self.forget()
		if self.saved is not None:
			frappe.db.set_single_value(SETTINGS, FIELD, self.saved)

	def forget(self):
		frappe.db.delete("Singles", {"doctype": SETTINGS, "field": FIELD})

	def boot(self):
		info = frappe._dict()
		extend_bootinfo(info)
		return info.erp_enhancements[FIELD]

	def test_on_by_itself_and_off_stays_off(self):
		self.assertEqual(frappe.get_meta(SETTINGS).get_field(FIELD).default, "1")
		self.forget()
		self.assertEqual(self.boot(), 0)  # the code is here, the site is not migrated yet
		set_new_settings()
		self.assertEqual(self.boot(), 1)
		frappe.db.set_single_value(SETTINGS, FIELD, 0)
		set_new_settings()
		self.assertEqual(self.boot(), 0)

	def test_a_setting_off_by_default_is_not_touched(self):
		before = frappe.db.get_singles_dict(SETTINGS).get("readable_report_tables")
		set_new_settings()
		self.assertEqual(frappe.db.get_singles_dict(SETTINGS).get("readable_report_tables"), before)

	def test_linked_with_the_hash_of_its_content(self):
		with open(frappe.get_app_path("erp_enhancements", "public", "js", "calendar.js"), "rb") as f:
			version = hashlib.md5(f.read(), usedforsecurity=False).hexdigest()[:10]
		self.assertIn(f"/assets/erp_enhancements/js/calendar.js?v={version}", hooks.app_include_js)
