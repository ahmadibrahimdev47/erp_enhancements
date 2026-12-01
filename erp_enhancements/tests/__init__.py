import frappe


def guard():
	"""Tests that write run only on a site made for them."""
	if not frappe.conf.get("allow_tests"):
		raise RuntimeError("These tests run only on a test site with allow_tests")
