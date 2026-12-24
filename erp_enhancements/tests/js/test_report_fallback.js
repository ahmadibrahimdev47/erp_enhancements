// The readable report table failing: the report opens in Frappe's own table by itself.
//   node apps/erp_enhancements/erp_enhancements/tests/js/test_report_fallback.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../../public/js/report_view.js"), "utf8");

// A table of Frappe that lost everything the readable one leans on.
function screen({ on = true, throws = false } = {}) {
	const seen = { warned: [], built: [], bars: 0 };
	class Standard {
		constructor(wrapper, options) {
			this.wrapper = wrapper;
			this.options = options;
			this.initializeComponents();
			if (throws) throw new Error("its own");
			seen.built.push(this);
		}
		initializeComponents() {}
	}
	const wrapper = {};
	const bar = { length: 1, empty: () => (seen.bars++, bar), append: () => bar };
	const page = { report_name: "Stock Balance", $report: { 0: wrapper, prev: () => bar } };
	const kept = {};
	const ctx = {
		console: { warn: (...a) => seen.warned.push(a) },
		DataTable: Standard,
		cint: (v) => parseInt(v, 10) || 0,
		__: (s) => s,
		$: () => ({ on: () => ({ append: () => ({}) }), append: () => ({}), text: () => ({}) }),
		localStorage: { getItem: (k) => kept[k] || null, setItem: (k, v) => (kept[k] = v) },
		setTimeout, Set, Map, WeakMap, Proxy, Reflect, JSON,
		frappe: { boot: { erp_enhancements: { report_view: on ? 1 : 0 } }, session: { user: "a@b.c" }, query_report: page },
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(SOURCE, ctx);
	return { ctx, seen, page, wrapper, Standard };
}

test("a table that cannot be built opens as Frappe's own, with one line in the console", () => {
	const { ctx, seen, page, wrapper, Standard } = screen();
	const table = new ctx.DataTable(wrapper, { data: [] });
	assert.equal(Object.getPrototypeOf(table), Standard.prototype);
	assert.equal(seen.warned.length, 1);
	assert.match(seen.warned[0][0], /Stock Balance/);
	// Its next runs go straight to Frappe's table; another report is tried on its own.
	new ctx.DataTable(wrapper, { data: [] });
	assert.equal(seen.warned.length, 1);
	page.report_name = "General Ledger";
	new ctx.DataTable(wrapper, { data: [] });
	assert.equal(seen.warned.length, 2);
	assert.equal(seen.built.filter((t) => Object.getPrototypeOf(t) === Standard.prototype).length, 3);
});

test("an error of Frappe's own table is Frappe's to say", () => {
	const { ctx, wrapper } = screen({ throws: true });
	assert.throws(() => new ctx.DataTable(wrapper, { data: [] }), /its own/);
});

test("turned off, or a table that is no report: nothing of it is touched", () => {
	const off = screen({ on: false });
	assert.equal(off.ctx.DataTable, off.Standard);
	const { ctx, seen, Standard } = screen();
	assert.equal(Object.getPrototypeOf(new ctx.DataTable({}, {})), Standard.prototype);
	assert.equal(seen.warned.length, 0);
});
