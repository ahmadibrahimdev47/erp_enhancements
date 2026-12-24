import frappe
from frappe.utils import cint


def after_install():
	setup()


def after_migrate():
	setup()


def after_app_install(app_name):
	# An app installed after this one may word the same texts otherwise (POSNext's "Submit").
	if app_name != "erp_enhancements":
		sync_translations()


def setup():
	set_new_settings()
	show_stock_row_expense_account()
	add_accounting_summary_links()
	sync_translations()


def set_new_settings():
	"""A setting that is on by default is on where it was never saved: Frappe gives a Single's new field no value
	on a site that has the Single already. What a user turned off stays off."""
	settings = "ERP Enhancements Settings"
	saved = frappe.db.get_singles_dict(settings)
	for df in frappe.get_meta(settings).fields:
		if df.fieldtype == "Check" and cint(df.default) and df.fieldname not in saved:
			frappe.db.set_single_value(settings, df.fieldname, 1)


def sync_translations():
	from erp_enhancements.setup.translations import sync

	sync()


# A Stock Entry row's Difference Account («حساب الفرق») as a column of the items grid: on a
# Material Issue of supplies it is the expense the issue is booked to, and inside the row's panel it
# was left as the default. The grid keeps within Frappe's 10 columns: numbers are narrowed first,
# then the least needed column leaves the grid (never the form).
GRID_COLUMNS = 10
STOCK_ROW = "Stock Entry Detail"
STOCK_ROW_NARROW = ("qty", "transfer_qty", "basic_rate")
STOCK_ROW_DROP = ("basic_amount", "amount", "valuation_rate", "basic_rate", "uom", "transfer_qty")


def _grid_width(df):
	"""Grid columns a field takes (Frappe's defaults when none is set)."""
	if cint(df.columns):
		return cint(df.columns)
	if df.fieldtype == "Check":
		return 1
	if df.fieldtype in ("Text", "Small Text", "Text Editor", "Long Text"):
		return 3
	return 2


def show_stock_row_expense_account():
	from frappe.custom.doctype.property_setter.property_setter import make_property_setter

	if not frappe.db.exists("DocType", STOCK_ROW):
		return

	def put(fieldname, prop, value, kind):
		make_property_setter(STOCK_ROW, fieldname, prop, value, kind, for_doctype=False, validate_fields_for_doctype=False)

	if not frappe.get_meta(STOCK_ROW).get_field("expense_account"):
		return
	put("expense_account", "in_list_view", 1, "Check")
	put("expense_account", "columns", 2, "Int")
	frappe.clear_cache(doctype=STOCK_ROW)
	widths = {df.fieldname: _grid_width(df) for df in frappe.get_meta(STOCK_ROW).fields if df.in_list_view}
	for fieldname in STOCK_ROW_NARROW:
		if sum(widths.values()) <= GRID_COLUMNS:
			break
		if widths.get(fieldname, 0) > 1:
			widths[fieldname] = 1
			put(fieldname, "columns", 1, "Int")
	for fieldname in STOCK_ROW_DROP:
		if sum(widths.values()) <= GRID_COLUMNS:
			break
		if fieldname in widths:
			widths.pop(fieldname)
			put(fieldname, "in_list_view", 0, "Check")
	frappe.clear_cache(doctype=STOCK_ROW)


# The Accounting sidebar's Reports: each summary right after its detailed report. Added to
# ERPNext's own sidebar records on every migrate, and only where it is missing: ERPNext's files are
# never edited, a sidebar ERPNext rewrites gets them again, and the report's roles decide who sees it.
SIDEBAR = "Sidebar"
SUMMARY_LINKS = (("Accounts Payable", "Accounts Payable Summary"), ("Accounts Receivable", "Accounts Receivable Summary"))


def add_accounting_summary_links():
	try:
		if not frappe.db.exists("DocType", SIDEBAR):
			return
		child = frappe.get_meta(SIDEBAR).get_field("items").options
	except Exception:
		return  # no sidebar of this kind on this version: nothing to add to
	added = False
	for after, report in SUMMARY_LINKS:
		if not frappe.db.exists("Report", report):
			continue
		for anchor in frappe.get_all(
			child,
			filters={"parenttype": SIDEBAR, "parentfield": "items", "link_type": "Report", "link_to": after},
			fields=["*"],
		):
			if frappe.db.exists(child, {"parent": anchor.parent, "parenttype": SIDEBAR, "link_to": report}):
				continue
			# Rows below make room; the new row copies its neighbour's place in the section.
			frappe.db.sql(
				f"update `tab{child}` set idx = idx + 1 where parent = %s and parenttype = %s and parentfield = 'items' and idx > %s",
				(anchor.parent, SIDEBAR, anchor.idx),
			)
			row = {k: v for k, v in anchor.items() if k not in ("name", "creation", "modified", "owner", "modified_by")}
			row.update({"doctype": child, "label": report, "link_to": report, "idx": anchor.idx + 1})
			frappe.get_doc(row).db_insert()
			added = True
	if added:
		frappe.clear_cache()
