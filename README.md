## ERP Enhancements

General improvements for Frappe and ERPNext v16, for any business that works in Arabic:

- **Almarai font**, served by the app itself (never from Google Fonts), for every desk page in every language. A machine with no internet still shows it.
- **Arabic wording of core strings** (`erp_enhancements/translations/ar.csv`): Frappe, ERPNext, HRMS and Insights texts in Modern Standard Arabic, in one glossary (a document is posted «ترحيل», a user is «المستخدم», a role «الدور»).
  For a short list of texts (`OVERRIDE` in `setup/translations.py`), an app installed later that words them otherwise does not win: the app writes a site Translation record with its own wording, and leaves alone any record a user wrote or edited.
- **Right to left**: pages with a chart no longer get a huge horizontal scrollbar (the charts' hidden text-measuring box is moved off the scrolling side).
- **Right to left calendar** (on by default: ERP Enhancements Settings > Right to Left Calendar), for users whose language is Arabic: the calendar of every date, date and time and date range field reads from the right, the first day of the week on the right, with its months, years and arrows. The clock stays left to right, and where the calendar opens does not change.
  It is a style on Frappe's own calendar (`public/js/calendar.js` only marks the page and turns the arrow keys of a date range).
  With the setting off too, the names Frappe misspells in Arabic are put right («الاثنين», «الجمعة», «أكتوبر»), and the names of the days no longer touch.
- **Narrow screens**: under 992 px the page buttons Frappe hides under "..." show as a second, scrollable header row; on phones the page title gets a menu icon.
- **Stock Entry**: a row's Difference Account («حساب الفرق») is a column of the items grid, which stays within Frappe's 10 columns.
- **Readable report tables** (off by default: ERP Enhancements Settings > Readable Report Tables), for every query and script report: headers in full on two lines, columns as wide as their text, the first column in place while scrolling sideways, a sideways scroll bar always in reach, dragging the table, and empty or repeated columns not shown (one press shows them).
  Reports with quantity and amount for each month show one of them at a time, keep the total in view and mark each row's highest and lowest month. Figures, export and print do not change, and each user can go back to the standard table from the report.
  In a right to left language texts start on the right under their title, codes and e-mails read from their own beginning, and a minus stays in front of its number.
  It extends `window.DataTable`, the class Frappe exposes for customizing report tables (`public/js/report_view.js`). Report Builder lists keep Frappe's table.
- **Accounting sidebar**: Accounts Payable Summary right after Accounts Payable, Accounts Receivable Summary right after Accounts Receivable.

### Requirements

Frappe v16 and ERPNext v16.

### Install

```bash
cd ~/frappe-bench
bench get-app https://github.com/ahmadibrahimdev47/erp_enhancements
bench --site <site> install-app erp_enhancements
bench --site <site> migrate
```

An app that needs it lists it in its `required_apps`, so bench installs it first.

### Design rules

- No core edits, no `override_doctype_class`, no `override_whitelisted_methods`, no monkey patches.
- Only generic changes: anything about one kind of business belongs in that business's app.
- One text, one file: an app built on this one never translates a text this app translates (a test checks it), so the result never depends on install order.

### Tests

```bash
bench --site <test site> run-tests --app erp_enhancements
```

```bash
node apps/erp_enhancements/erp_enhancements/tests/js/test_report_view.js
node apps/erp_enhancements/erp_enhancements/tests/js/test_report_fallback.js
node apps/erp_enhancements/erp_enhancements/tests/js/test_calendar.js
```

The tests that write need `allow_tests` in the site config.

### License

MIT. The Almarai font (Boutros Fonts) is under the SIL Open Font License 1.1, see `erp_enhancements/public/fonts/README.md`.
