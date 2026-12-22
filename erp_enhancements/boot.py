import frappe
from frappe.utils import cint

SETTINGS = "ERP Enhancements Settings"


def extend_bootinfo(bootinfo):
	"""What the desk scripts of this app need to know before the first page is drawn."""
	try:
		report_view = cint(frappe.db.get_single_value(SETTINGS, "readable_report_tables"))
	except frappe.DoesNotExistError:
		# The code is updated and this site is not migrated yet: the desk must still open.
		frappe.clear_last_message()
		report_view = 0
	bootinfo.erp_enhancements = {"report_view": report_view}
