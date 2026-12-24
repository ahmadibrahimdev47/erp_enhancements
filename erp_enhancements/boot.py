import frappe
from frappe.utils import cint

SETTINGS = "ERP Enhancements Settings"


def extend_bootinfo(bootinfo):
	"""What the desk scripts of this app need to know before the first page is drawn. A setting this site does not
	have yet (the code is updated, the site is not migrated) is off: the desk must still open."""
	values = frappe.db.get_singles_dict(SETTINGS)
	bootinfo.erp_enhancements = {
		"report_view": cint(values.get("readable_report_tables")),
		"rtl_calendar": cint(values.get("rtl_calendar")),
	}
