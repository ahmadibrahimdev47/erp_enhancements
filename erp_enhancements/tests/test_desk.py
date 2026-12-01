"""Desk fixes on ERPNext's own screens.

bench --site <test site> run-tests --app erp_enhancements --module erp_enhancements.tests.test_desk
"""

import frappe
from frappe.tests import IntegrationTestCase

from erp_enhancements.setup import install
from erp_enhancements.tests import guard


class TestAccountingSummaryLinks(IntegrationTestCase):
	"""Each summary report follows its detailed report in ERPNext's sidebars, once."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		guard()

	def test_each_summary_follows_its_report_once(self):
		if not frappe.db.exists("DocType", install.SIDEBAR):
			self.skipTest("No sidebar doctype on this version")
		install.add_accounting_summary_links()
		install.add_accounting_summary_links()  # again: nothing more
		child = frappe.get_meta(install.SIDEBAR).get_field("items").options
		for after, report in install.SUMMARY_LINKS:
			if not frappe.db.exists("Report", report):
				continue
			for anchor in frappe.get_all(
				child, filters={"parenttype": install.SIDEBAR, "link_type": "Report", "link_to": after}, fields=["parent", "idx"]
			):
				with self.subTest(sidebar=anchor.parent, report=report):
					rows = frappe.get_all(
						child, filters={"parent": anchor.parent, "parenttype": install.SIDEBAR, "link_to": report}, fields=["idx"]
					)
					self.assertEqual([r.idx for r in rows], [anchor.idx + 1])


class TestStockRowExpenseAccount(IntegrationTestCase):
	"""A Stock Entry row's Difference Account is a grid column, within Frappe's 10 columns."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		guard()

	def test_the_account_is_a_column_and_the_grid_fits(self):
		install.show_stock_row_expense_account()
		install.show_stock_row_expense_account()  # every migrate: the same grid
		meta = frappe.get_meta(install.STOCK_ROW)
		df = meta.get_field("expense_account")
		self.assertEqual((df.in_list_view, df.columns), (1, 2))
		self.assertFalse(df.hidden)
		shown = [d for d in meta.fields if d.in_list_view]
		self.assertLessEqual(sum(install._grid_width(d) for d in shown), install.GRID_COLUMNS)
		# What the grid needs to issue stock stays in it.
		self.assertTrue({"item_code", "qty", "expense_account"} <= {d.fieldname for d in shown})
