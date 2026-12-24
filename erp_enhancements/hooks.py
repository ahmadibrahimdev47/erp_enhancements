app_name = "erp_enhancements"
app_title = "ERP Enhancements"
app_publisher = "ERP Enhancements"
app_description = "Arabic base for Frappe and ERPNext v16: the Almarai font served locally, Arabic wording of core strings and small desk fixes"
app_email = ""
app_license = "MIT"

required_apps = ["erpnext"]


def _versioned(path):
	"""The asset path with a hash of its content: nginx tells browsers to keep /assets for a year, so a
	plain path keeps an old copy after an update. A new content is a new URL."""
	import hashlib
	import os

	local = os.path.join(os.path.dirname(__file__), "public", path.split("/", 3)[3])
	try:
		with open(local, "rb") as f:
			return f"{path}?v={hashlib.md5(f.read(), usedforsecurity=False).hexdigest()[:10]}"
	except OSError:
		return path


# The Almarai font, served from this app (a site may have no internet: never Google Fonts), and the
# desk fixes for narrow screens.
app_include_css = _versioned("/assets/erp_enhancements/css/erp_enhancements.css")

# Readable report tables: extends the table class Frappe exposes for customizing (window.DataTable), and
# only where ERP Enhancements Settings turns it on.
# The calendar right to left in Arabic: a mark for the style above, where the same settings leave it on.
app_include_js = [
	_versioned("/assets/erp_enhancements/js/report_view.js"),
	_versioned("/assets/erp_enhancements/js/calendar.js"),
]
extend_bootinfo = "erp_enhancements.boot.extend_bootinfo"

# Design rules (see README):
# - No override_doctype_class, no override_whitelisted_methods, no monkey patches, no core edits.
# - Only generic changes: anything about one business belongs in that business's app.

after_install = "erp_enhancements.setup.install.after_install"
after_migrate = "erp_enhancements.setup.install.after_migrate"
after_app_install = "erp_enhancements.setup.install.after_app_install"
