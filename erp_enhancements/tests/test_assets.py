"""The font ships with the app, and no Arabic text is translated by two apps.

bench --site <test site> run-tests --app erp_enhancements --module erp_enhancements.tests.test_assets
"""

import csv
import hashlib
import os
import re

import frappe
from frappe.tests import UnitTestCase

from erp_enhancements import hooks
from erp_enhancements.setup.translations import OVERRIDE

APP = "erp_enhancements"
FONTS = ("Almarai-Light.ttf", "Almarai-Regular.ttf", "Almarai-Bold.ttf", "Almarai-ExtraBold.ttf")


def public(*parts):
	return frappe.get_app_path(APP, "public", *parts)


def keys(app):
	"""Keys ("source" or "source:context") of an app's ar.csv, with each one's count."""
	path = frappe.get_app_path(app, "translations", "ar.csv")
	out = {}
	if not os.path.exists(path):
		return out
	with open(path, encoding="utf-8", newline="") as f:
		for row in csv.reader(f):
			if len(row) >= 2 and row[0]:
				k = f"{row[0]}:{row[2]}" if len(row) > 2 and row[2] else row[0]
				out[k] = out.get(k, 0) + 1
	return out


def apps_requiring_us():
	out = []
	for app in frappe.get_all_apps(with_internal_apps=False):
		if app == APP:
			continue
		try:
			required = frappe.get_hooks("required_apps", app_name=app) or []
		except Exception:
			continue
		if APP in required:
			out.append(app)
	return out


class TestFont(UnitTestCase):
	def test_every_weight_is_served_by_this_app(self):
		for name in FONTS:
			with self.subTest(font=name):
				path = public("fonts", name)
				self.assertTrue(os.path.isfile(path), path)
				with open(path, "rb") as f:
					self.assertEqual(f.read(4), b"\x00\x01\x00\x00", "not a TrueType font")

	def test_the_css_points_at_those_files_and_never_at_google(self):
		with open(public("css", f"{APP}.css"), "rb") as f:
			raw = f.read()
		# Linked with a hash of its content, so a browser drops an old copy after an update.
		version = hashlib.md5(raw, usedforsecurity=False).hexdigest()[:10]
		self.assertEqual(hooks.app_include_css, f"/assets/{APP}/css/{APP}.css?v={version}")
		css = raw.decode("utf-8")
		urls = re.findall(r"url\('(/assets/[^']+\.ttf)'\)", css)
		self.assertEqual(sorted(u.rsplit("/", 1)[1] for u in urls), sorted(FONTS))
		for url in urls:
			self.assertTrue(url.startswith(f"/assets/{APP}/fonts/"), url)
		self.assertNotIn("googleapis", css)
		self.assertIn("body, html[lang=\"ar\"] body{font-family:'Almarai'", css)


class TestTranslations(UnitTestCase):
	def test_no_text_twice_in_this_file(self):
		self.assertEqual([k for k, n in keys(APP).items() if n > 1], [])

	def test_no_text_in_an_app_built_on_this_one(self):
		# Two files with one text would let the install order decide which Arabic shows.
		mine = set(keys(APP))
		for app in apps_requiring_us():
			with self.subTest(app=app):
				self.assertEqual(sorted(mine & set(keys(app))), [])

	def test_party_is_never_a_political_party(self):
		# ERPNext's Arabic turns the accounting "Party" into «حزب»; this file words every such text «الطرف».
		from frappe.translate import get_all_translations

		self.assertEqual(sorted(k for k, v in get_all_translations("ar").items() if "حزب" in v), [])

	def test_every_override_is_translated_here(self):
		mine = keys(APP)
		self.assertEqual([k for k in OVERRIDE if k not in mine], [])
