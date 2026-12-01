app_name = "erp_enhancements"
app_title = "ERP Enhancements"
app_publisher = "ERP Enhancements"
app_description = "Arabic base for Frappe and ERPNext v16: the Almarai font served locally, Arabic wording of core strings and small desk fixes"
app_email = ""
app_license = "MIT"

required_apps = ["erpnext"]

# The Almarai font, served from this app (a site may have no internet: never Google Fonts), and the
# desk fixes for narrow screens.
app_include_css = "/assets/erp_enhancements/css/erp_enhancements.css"

# Design rules (see README):
# - No override_doctype_class, no override_whitelisted_methods, no monkey patches, no core edits.
# - Only generic changes: anything about one business belongs in that business's app.

after_install = "erp_enhancements.setup.install.after_install"
after_migrate = "erp_enhancements.setup.install.after_migrate"
after_app_install = "erp_enhancements.setup.install.after_app_install"
