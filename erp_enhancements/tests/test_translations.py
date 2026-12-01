"""This app's Arabic wins over apps installed after it. Run only on a throw-away test site:

bench --site <test site> run-tests --app erp_enhancements --module erp_enhancements.tests.test_translations
"""

import frappe
from frappe.tests import IntegrationTestCase

from erp_enhancements.setup import translations
from erp_enhancements.tests import guard


class TestTranslationOverrides(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		guard()

	def test_our_wording_wins(self):
		translations.sync()
		translations.sync()  # twice: nothing new on the second run
		from frappe.translate import get_all_translations

		merged = get_all_translations("ar")
		mine = {translations.key(s, c): t for s, c, t in translations.own_rows()}
		self.assertEqual(merged.get("Submit"), mine["Submit"])
		written = frappe.parse_json(frappe.db.get_global(translations.WRITTEN) or "{}")
		for k, (source, context, text) in written.items():
			self.assertEqual(merged.get(k), text, k)
			self.assertEqual(len(frappe.get_all("Translation", filters={"language": "ar", "source_text": source,
				"context": context or ("is", "not set")})), 1, k)

	def test_user_record_is_left_alone(self):
		translations.sync()
		written = frappe.parse_json(frappe.db.get_global(translations.WRITTEN) or "{}")
		if not written:
			self.skipTest("No app installed after this one disagrees with it on this site")
		k, (source, context, _text) = next(iter(written.items()))
		row = translations.find(source, context)
		frappe.db.set_value("Translation", row.name, "translated_text", "USER WORDING")
		translations.sync()
		self.assertEqual(frappe.db.get_value("Translation", row.name, "translated_text"), "USER WORDING")
		self.assertNotIn(k, frappe.parse_json(frappe.db.get_global(translations.WRITTEN) or "{}"))
		frappe.delete_doc("Translation", row.name, force=True)
		translations.sync()  # our record comes back
		self.assertIn(k, frappe.parse_json(frappe.db.get_global(translations.WRITTEN) or "{}"))

	def test_records_of_the_former_owner_are_taken_over(self):
		former = translations.FORMER_WRITTEN[0]
		before = frappe.db.get_global(translations.WRITTEN)
		try:
			frappe.db.set_global(former, frappe.as_json({"X-Test-Text": ["X-Test-Text", "", "نص"]}))
			written = translations._written()
			self.assertIn("X-Test-Text", written)
			self.assertEqual(frappe.parse_json(frappe.db.get_global(former)), {})
		finally:
			frappe.db.set_global(former, "{}")
			frappe.db.set_global(translations.WRITTEN, before or "{}")
