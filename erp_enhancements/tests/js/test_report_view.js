// What the readable report table draws, as plain functions over columns and rows.
//   node apps/erp_enhancements/erp_enhancements/tests/js/test_report_view.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const view = require(path.join(__dirname, "../../public/js/report_view.js"));

const col = (id, name, fieldtype) => ({ id, name, fieldtype });
const trend = (months, qty, amt, totals) => [
	col("item", "Item", "Link"),
	col("currency", "Currency", "Link"),
	...months.flatMap((m, i) => [col(`q${i}`, `${m} (${qty})`, "Float"), col(`a${i}`, `${m} (${amt})`, "Currency")]),
	...totals,
];

test("a report by month has two measures and their totals", () => {
	const kinds = view.period_pairs(
		trend(["Jan", "Feb", "Mar"], "Qty", "Amt", [col("tq", "Total(Qty)", "Float"), col("ta", "Total(Amt)", "Currency")])
	);
	assert.deepEqual(kinds.map((k) => k.label), ["Qty", "Amt"]);
	assert.deepEqual(kinds[1].periods, ["a0", "a1", "a2"]);
	assert.deepEqual(kinds.map((k) => k.totals), [["tq"], ["ta"]]);
});

test("the totals are found in Arabic too, whatever their label", () => {
	const kinds = view.period_pairs(
		trend(["يناير", "فبراير"], "الكمية", "المبلغ", [col("tq", "إجمالي الكمية", "Float"), col("ta", "إجمالي المبلغ", "Currency")])
	);
	assert.deepEqual(kinds[0].periods, ["q0", "q1"]);
	assert.deepEqual(kinds.map((k) => k.totals), [["tq"], ["ta"]]);
});

test("an ordinary report has no measures to choose from", () => {
	assert.equal(view.period_pairs([col("a", "Debit (EGP)", "Currency"), col("b", "Credit (EGP)", "Currency"), col("c", "Balance (EGP)", "Currency"), col("d", "Account", "Link")]), null);
	assert.equal(view.period_pairs([col("a", "Item", "Link")]), null);
	assert.equal(view.period_pairs([]), null);
});

test("a single measure over dated periods with a total last", () => {
	const columns = [col("account", "Account", "Link"), ...[1, 2, 3].map((i) => col(`p${i}`, `Month ${i} 2026`, "Currency")), col("total", "Total", "Currency")];
	assert.deepEqual(view.single_periods(columns), { periods: ["p1", "p2", "p3"], totals: ["total"] });
	assert.equal(view.single_periods([col("net", "Net", "Currency"), col("tax", "Tax", "Currency"), col("fee", "Fee", "Currency"), col("total", "Total", "Currency")]), null);
});

test("empty columns and repeated texts are needless; numbers and the first column never are", () => {
	const columns = [col("code", "Code", "Link"), col("name", "Name", "Data"), col("table", "Table", "Link"), col("qty", "Qty", "Float"), col("same", "Same", "Float"), col("why", "Reason", "Data")];
	const rows = [
		{ code: "Tea", name: "Tea", table: null, qty: 0, same: 0, why: "x" },
		{ code: "Rice", name: "Rice", table: "", qty: 0, same: 0, why: "y" },
	];
	assert.deepEqual([...view.needless_columns(columns, rows)], [["name", "repeated"], ["table", "empty"]]);
	rows[1].name = "White rice";
	assert.deepEqual([...view.needless_columns(columns, rows).keys()], ["table"]);
	// The total row names itself in the first column only, and a doubled space is not another name.
	const totals = [{ code: "Tea  green", name: "Tea green", qty: 1, same: 1, why: "x", table: 1 }, { code: "'Total'", name: null, qty: 1, same: 1, why: "y" }];
	assert.deepEqual([...view.needless_columns(columns, totals).keys()], ["name"]);
	const money = [col("code", "Code", "Link"), { ...col("cur", "Currency", "Link"), options: "Currency" }, col("amount", "Amount", "Currency")];
	assert.deepEqual([...view.needless_columns(money, [{ code: "a", cur: "EGP", amount: 1 }, { code: "b", cur: "EGP", amount: 2 }]).keys()], ["cur"]);
	assert.equal(view.needless_columns(money, [{ code: "a", cur: "EGP", amount: 1 }, { code: "b", cur: "USD", amount: 2 }]).size, 0);
	assert.equal(view.needless_columns(columns, []).size, 0);
	assert.equal(view.needless_columns([col("code", "Code", "Link")], [{ code: null }]).size, 0);
});

test("months with nothing are left out at the ends, never between two others", () => {
	const ids = ["jan", "feb", "mar", "apr", "may"];
	assert.deepEqual(view.idle_periods(ids, [{ jan: null, feb: 3, mar: 0, apr: 5, may: 0 }, { jan: 0, feb: 1, mar: null, apr: 2 }]), ["jan", "may"]);
	assert.deepEqual(view.idle_periods(ids, [{}]), []);
	assert.deepEqual(view.idle_periods(ids, [{ jan: 1, feb: 1, mar: 1, apr: 1, may: 1 }]), []);
});

test("the highest and lowest leave out empty months, and need three values", () => {
	assert.deepEqual(view.extremes({ a: 5, b: 0, c: 9, d: null, e: 2 }, ["a", "b", "c", "d", "e"]), { max: 9, min: 2 });
	assert.equal(view.extremes({ a: 5, b: 9 }, ["a", "b"]), null);
	assert.equal(view.extremes({ a: 5, b: 5, c: 5 }, ["a", "b", "c"]), null);
});

test("only zeros that say nothing are dropped", () => {
	assert.equal(view.trim_decimals("1.00000", "."), "1");
	assert.equal(view.trim_decimals("1,250.50000", "."), "1,250.5");
	assert.equal(view.trim_decimals("100", "."), "100");
	assert.equal(view.trim_decimals("1.250,500", ","), "1.250,5");
	assert.equal(view.trim_decimals("1,000", ""), "1,000");
	assert.equal(view.replace_number("<div style='width: 1.00px'>1.00</div>", "1.00", "1"), "<div style='width: 1.00px'>1</div>");
	assert.equal(view.replace_number("<b>other</b>", "1.00", "1"), "<b>other</b>");
});

test("a minus stays in front of its number in a right to left cell", () => {
	assert.equal(view.keep_minus_in_front("<div style='text-align: right'>-105.01 EGP</div>"), "<div style='text-align: right'>\u200E-105.01 EGP</div>");
	assert.equal(view.keep_minus_in_front("-3"), "\u200E-3");
	assert.equal(view.keep_minus_in_front("<a href='#x-1'>12</a>"), "<a href='#x-1'>12</a>");
});

test("a header is measured on two lines at most", () => {
	const length = (text) => text.length;
	assert.equal(view.header_width("Amount", length), 6);
	assert.equal(view.header_width("one two three four", length), 10);
});

test("pinned cells stay at their side while the row moves", () => {
	const start = { side: "start", at: 40, offset: 40, width: 300 };
	assert.equal(view.pin_shift(start, 0, 1000), 0);
	assert.equal(view.pin_shift(start, 250, 1000), 250);
	// A pinned column further in moves only once the scroll reaches it.
	assert.equal(view.pin_shift({ side: "start", at: 200, offset: 40, width: 80 }, 100, 1000), 0);
	const end = { side: "end", at: 1900, offset: 0, width: 100 };
	assert.equal(view.pin_shift(end, 0, 1000), -1000);
	assert.equal(view.pin_shift(end, 1000, 1000), 0);
});
