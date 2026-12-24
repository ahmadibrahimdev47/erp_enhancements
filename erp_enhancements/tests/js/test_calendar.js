// The calendar right to left: for whom, and its arrow keys.
//   node apps/erp_enhancements/erp_enhancements/tests/js/test_calendar.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../../public/js/calendar.js"), "utf8");
const STYLE = fs.readFileSync(path.join(__dirname, "../../public/css/erp_enhancements.css"), "utf8");

function page(boot, opts, words) {
	const marks = {};
	const on = {};
	const told = [];
	const $ = () => ({ data: () => opts && { opts }, triggerHandler: (e) => told.push([e.type, e.which, !!e.ctrlKey]) });
	$.Event = (type, more) => ({ type, ...more });
	if (words) $.fn = { datepicker: { language: words } };
	const window = {
		$,
		frappe: { boot },
		document: { documentElement: { setAttribute: (k, v) => (marks[k] = v) }, addEventListener: (type, fn) => (on[type] = fn) },
	};
	vm.runInNewContext(SOURCE, { window });
	const press = (type, which, more) => {
		const e = { type, which, target: {}, stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...more };
		if (on[type]) on[type](e);
		return e.stopped;
	};
	return { marks, told, press };
}
const ON = { erp_enhancements: { rtl_calendar: 1 } };

test("in Arabic, and where it is not turned off", () => {
	const marked = (boot) => page(boot).marks["data-ee-calendar"];
	assert.equal(marked({ ...ON, lang: "ar" }), "rtl");
	assert.equal(marked({ ...ON, lang: "ar-EG" }), "rtl");
	assert.equal(marked({ ...ON, user: { language: "ar" } }), "rtl");
	for (const boot of [{ ...ON, lang: "en" }, { ...ON, lang: "fa" }, { ...ON, lang: "arn" }, { lang: "ar" }, { erp_enhancements: { rtl_calendar: 0 }, lang: "ar" }, undefined]) {
		assert.equal(marked(boot), undefined, JSON.stringify(boot));
	}
});

test("the misspelled names are put right, whatever the setting", () => {
	const words = () => ({
		ar: { days: ["الأحد", "الأثنين", "الجمعه"], daysMin: ["الأثنين", "الجمعة"], months: ["سبتمبر", "اكتوبر"], today: "اليوم" },
		en: { days: ["Sunday"] },
	});
	const after = (boot) => {
		const w = words();
		page(boot, null, w);
		return JSON.parse(JSON.stringify(w));
	};
	const right = { ...words(), ar: { days: ["الأحد", "الاثنين", "الجمعة"], daysMin: ["الاثنين", "الجمعة"], months: ["سبتمبر", "أكتوبر"], today: "اليوم" } };
	assert.deepEqual(after({ ...ON, lang: "ar" }), right);
	assert.deepEqual(after({ erp_enhancements: { rtl_calendar: 0 }, lang: "ar" }), right);
	assert.deepEqual(after({ ...ON, lang: "en" }), words());
});

test("the left arrow is the day on the left, in a calendar that is walked with the arrows", () => {
	const range = page({ ...ON, lang: "ar" }, { keyboardNav: true });
	assert.equal(range.press("keydown", 37), true);
	assert.equal(range.press("keyup", 37), true);
	assert.equal(range.press("keydown", 39, { ctrlKey: true }), true);
	assert.deepEqual(range.told, [["keydown", 39, false], ["keyup", 39, false], ["keydown", 37, true]]);
	for (const key of [38, 40, 13, 65]) assert.equal(range.press("keydown", key), false);
	// A text, a date field with no arrow keys, a time: their arrows are their own.
	for (const opts of [null, { keyboardNav: false }, { keyboardNav: true, onlyTimepicker: true }]) {
		const field = page({ ...ON, lang: "ar" }, opts);
		assert.equal(field.press("keydown", 37), false);
		assert.equal(field.press("keyup", 37), false);
		assert.deepEqual(field.told, []);
	}
	assert.equal(page({ ...ON, lang: "en" }, { keyboardNav: true }).press("keydown", 37), false);
});

test("no rule of the calendar reaches another language, nor turns it without the mark", () => {
	const rules = STYLE.split("\n").filter((line) => line.includes(".datepicker"));
	assert.ok(rules.length >= 7);
	for (const rule of rules) {
		if (rule.startsWith('html[lang="ar"] ')) assert.doesNotMatch(rule, /direction|scaleX/);
		else assert.ok(rule.startsWith('html[data-ee-calendar="rtl"] '), rule);
	}
});
