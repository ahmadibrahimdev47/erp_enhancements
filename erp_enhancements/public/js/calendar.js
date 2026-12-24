// The calendar of the date fields right to left, for a user whose language is Arabic: the first day of the
// week on the right, as the rest of the screen reads. Frappe draws it left to right in every language.
//
// How: a mark on the page that the style of this app answers to (public/css/erp_enhancements.css). The clock
// of a date and time field stays left to right, as a time is written.
//
// ERP Enhancements Settings turns it off; other languages see no change. The names of the days and the months
// Frappe misspells in Arabic are put right either way.
(function (root) {
	"use strict";

	const boot = (root.frappe && root.frappe.boot) || {};
	const language = String(boot.lang || (boot.user && boot.user.language) || "");
	if (!/^ar\b/i.test(language)) return;

	// The words the calendar is given for each language: a list that is open to change. Only the misspelled
	// ones, so a word Frappe rights itself stays its own.
	const RIGHT_NAMES = { "الأثنين": "الاثنين", "الجمعه": "الجمعة", "اكتوبر": "أكتوبر" };
	const picker = root.$ && root.$.fn && root.$.fn.datepicker;
	const arabic = picker && picker.language && picker.language.ar;
	for (const list of ["days", "daysShort", "daysMin", "months", "monthsShort"]) {
		if (arabic && Array.isArray(arabic[list])) arabic[list] = arabic[list].map((name) => RIGHT_NAMES[name] || name);
	}

	if (!boot.erp_enhancements || !Number(boot.erp_enhancements.rtl_calendar)) return;
	root.document.documentElement.setAttribute("data-ee-calendar", "rtl");

	// A date range is walked with the arrow keys too, and its left arrow is the day before. That day is on the
	// right now: the calendar is told the other arrow. Its other fields have no arrow keys (Frappe).
	const LEFT = 37;
	const RIGHT = 39;
	const held = {};
	const other = (key) => (key === LEFT ? RIGHT : LEFT);

	function swap(e) {
		if (e.which !== LEFT && e.which !== RIGHT) return;
		if (e.type === "keyup") {
			// Let go as it was pressed, or the calendar takes the key for one still held.
			if (!held[e.which]) return;
			held[e.which] = false;
		} else {
			const picker = root.$(e.target).data("datepicker");
			if (!picker || !picker.opts || !picker.opts.keyboardNav || picker.opts.onlyTimepicker) return;
			held[e.which] = true;
			e.preventDefault();
		}
		e.stopImmediatePropagation();
		const { ctrlKey, shiftKey, altKey, metaKey } = e;
		root.$(e.target).triggerHandler(root.$.Event(e.type, { which: other(e.which), keyCode: other(e.which), ctrlKey, shiftKey, altKey, metaKey }));
	}
	root.document.addEventListener("keydown", swap, true);
	root.document.addEventListener("keyup", swap, true);
})(typeof window === "undefined" ? globalThis : window);
