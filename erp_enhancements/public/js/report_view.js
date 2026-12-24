// A more readable table for every query and script report: headers in full (two lines when long), columns as
// wide as their text, the name column in place while scrolling, a sideways scroll bar always in reach,
// and empty or repeated columns out of the way.
//
// How: Frappe exposes the report table's class as window.DataTable "to allow customizations", and the
// report page builds its table from it. Here it is replaced by one that extends it. The report, its
// data, its export and its print are not touched: a column out of the way is only not drawn.
//
// Off unless the site turns it on (ERP Enhancements Settings), and each user can go back to the
// standard table from the bar above any report. When anything here fails, as after an update of Frappe that
// changes its table, the report opens in Frappe's own table by itself, with one line in the console.
(function (root) {
	"use strict";

	const STANDARD_COLUMNS = ["_rowIndex", "_checkbox"];
	const NUMERIC = ["Int", "Float", "Currency", "Percent", "Duration"];
	const TEXT = ["Data", "Link", "Dynamic Link", "Small Text", "Text", "Read Only", undefined, null, ""];
	const SUMMED = ["Int", "Float", "Currency", "Duration"];
	const WIDTH = { min: 56, number: 74, text: 300, first: 340, tree: 440 };
	const CELL_PADDING = 24;
	const HEADER_PADDING = 32;
	const MAX_MEASURED_ROWS = 4000;
	const MEASURED = 8;

	const is_blank = (v) => v === null || v === undefined || v === "";

	// ---- What to draw: plain functions over columns and rows (tested in node) ----

	/** "Jan (Qty)" -> {period: "Jan", kind: "Qty"}. */
	function split_label(label) {
		const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(String(label || "").trim());
		return m ? { period: m[1].trim(), kind: m[2].trim() } : null;
	}

	/** Columns that repeat two measures for each period (quantity and amount of every month), and the
	 * two totals that follow them. Null when the report is not of that shape. */
	function period_pairs(columns) {
		for (let start = 0; start + 3 < columns.length; start++) {
			const a = columns[start];
			const b = columns[start + 1];
			const first = split_label(a.name);
			const second = split_label(b.name);
			if (!first || !second || first.period !== second.period || first.kind === second.kind) continue;
			if (!NUMERIC.includes(a.fieldtype) || !NUMERIC.includes(b.fieldtype)) continue;

			const kinds = [
				{ label: first.kind, fieldtype: a.fieldtype, periods: [], totals: [] },
				{ label: second.kind, fieldtype: b.fieldtype, periods: [], totals: [] },
			];
			let i = start;
			for (; i + 1 < columns.length; i += 2) {
				const x = split_label(columns[i].name);
				const y = split_label(columns[i + 1].name);
				if (!x || !y || x.period !== y.period || x.kind !== first.kind || y.kind !== second.kind) break;
				kinds[0].periods.push(columns[i].id);
				kinds[1].periods.push(columns[i + 1].id);
			}
			// The totals: the pair after the periods (its label may be worded otherwise), or the last
			// pair itself when nothing follows it.
			const rest = columns.slice(i);
			if (rest.length === 2 && rest[0].fieldtype === a.fieldtype && rest[1].fieldtype === b.fieldtype) {
				kinds.forEach((kind, k) => kind.totals.push(rest[k].id));
			} else if (!rest.length && kinds[0].periods.length > 2) {
				kinds.forEach((kind) => kind.totals.push(kind.periods.pop()));
			}
			return kinds[0].periods.length > 1 ? kinds : null;
		}
		return null;
	}

	/** One measure over periods with a "total" column last (Sales Analytics by month). */
	function single_periods(columns) {
		const last = columns[columns.length - 1];
		if (!last || last.id !== "total" || !NUMERIC.includes(last.fieldtype)) return null;
		const periods = [];
		for (let i = columns.length - 2; i >= 0; i--) {
			if (columns[i].fieldtype !== last.fieldtype || !/[\d٠-٩]/.test(columns[i].name || "")) break;
			periods.unshift(columns[i].id);
		}
		return periods.length > 2 ? { periods, totals: [last.id] } : null;
	}

	const same_text = (a, b) => a === b || String(a).replace(/\s+/g, " ").trim() === String(b).replace(/\s+/g, " ").trim();

	/** Columns with nothing in any row, text columns that say nothing an earlier one does not (a total
	 * row leaves them blank), and a currency column with one currency, which every amount shows already.
	 * Never the first column (it carries the word "Total") and never a number: a zero is news. */
	function needless_columns(columns, rows) {
		const out = new Map();
		if (!rows.length) return out;
		const kept = [];
		columns.forEach((col, i) => {
			if (i && rows.every((row) => is_blank(row[col.id]))) {
				out.set(col.id, "empty");
				return;
			}
			if (!TEXT.includes(col.fieldtype)) return;
			const twin = i && kept.find((other) => rows.every((row) => is_blank(row[col.id]) || same_text(row[col.id], row[other.id])));
			const one_currency =
				i &&
				col.options === "Currency" &&
				columns.some((other) => other.fieldtype === "Currency") &&
				new Set(rows.map((row) => row[col.id]).filter((v) => !is_blank(v))).size === 1;
			if (twin || one_currency) out.set(col.id, "repeated");
			else kept.push(col);
		});
		return out;
	}

	/** Periods at either end with nothing in any row (months to come, months before the first sale). A
	 * quiet month between two others stays: that is news. */
	function idle_periods(ids, rows) {
		const idle = ids.map((id) => rows.every((row) => is_blank(row[id]) || row[id] === 0));
		if (!idle.includes(false)) return [];
		return ids.filter((id, i) => idle[i] && (!idle.slice(0, i).includes(false) || !idle.slice(i).includes(false)));
	}

	/** The highest and lowest non-zero value of a row over its periods; null when there is nothing to compare. */
	function extremes(row, ids) {
		const values = ids.map((id) => row[id]).filter((v) => typeof v === "number" && v !== 0);
		if (values.length < 3) return null;
		const max = Math.max(...values);
		const min = Math.min(...values);
		return max === min ? null : { max, min };
	}

	/** "1,250.50000" -> "1,250.5", "3.00000" -> "3". */
	function trim_decimals(text, decimal) {
		if (!decimal || !text.includes(decimal)) return text;
		const trimmed = text.replace(/0+$/, "");
		return trimmed.endsWith(decimal) ? trimmed.slice(0, -decimal.length) : trimmed;
	}

	/** Swap the number inside a formatted cell, keeping the markup around it. */
	function replace_number(html, full, short) {
		if (full === short) return html;
		const at = html.lastIndexOf(full);
		return at < 0 ? html : html.slice(0, at) + short + html.slice(at + full.length);
	}

	/** In a right to left cell "-5.00" is drawn "5.00-": a mark before the minus keeps it in front. */
	function keep_minus_in_front(html) {
		return html.replace(/(^|>)(\s*)-(?=[\d٠-٩])/, "$1$2\u200E-");
	}

	/** The narrowest width that shows a header in full on two lines at most. */
	function header_width(text, measure) {
		const words = String(text || "").trim().split(/\s+/);
		let best = measure(words.join(" "));
		for (let i = 1; i < words.length; i++) {
			best = Math.min(best, Math.max(measure(words.slice(0, i).join(" ")), measure(words.slice(i).join(" "))));
		}
		return best;
	}

	/** How far to move a pinned header or total cell. Its row has already moved with the body by
	 * `scrolled`; the result is measured from the side the row starts at. */
	function pin_shift(pin, scrolled, viewport) {
		if (pin.side === "start") return Math.max(0, scrolled - (pin.at - pin.offset));
		return Math.min(0, viewport - pin.offset - pin.width - pin.at + scrolled);
	}

	const plain = {
		split_label, period_pairs, single_periods, needless_columns, idle_periods, extremes, trim_decimals, replace_number, keep_minus_in_front, header_width, pin_shift,
	};
	if (typeof module !== "undefined" && module.exports) {
		module.exports = plain;
		return;
	}

	// ---- What each user chose, per report, in this browser ----

	const store = {
		key: (name) => `erp_enhancements:report:${frappe.session.user}:${name}`,
		get(name) {
			try {
				return JSON.parse(localStorage.getItem(this.key(name))) || {};
			} catch (e) {
				return {};
			}
		},
		set(name, value) {
			try {
				localStorage.setItem(this.key(name), JSON.stringify(value));
			} catch (e) {
				// No storage in this browser: the choice lasts until the page is left.
			}
		},
	};
	const GENERAL = "*";

	// ---- The table ----

	const Standard = root.DataTable;
	const site_wants_it = () => cint(frappe.boot && frappe.boot.erp_enhancements && frappe.boot.erp_enhancements.report_view);
	if (!Standard || !site_wants_it()) return;

	/** The report page a table is being built for, if it is one. */
	function page_of(wrapper) {
		const page = frappe.query_report;
		return page && page.$report && page.$report[0] === wrapper ? page : null;
	}

	/** The reports whose readable table failed since the page was opened: they stay in Frappe's own. */
	const failed = new Set();
	/** The layout of the table being built now, to clear what it left when it fails half way. */
	let building = null;

	function note_failure(page, error) {
		failed.add(page.report_name);
		console.warn(`erp_enhancements: the readable table failed in "${page.report_name}", Frappe's own is shown.`, error);
	}

	/** Every step the table or the window takes into the layout, so a failure in one never closes the report. */
	const STEPS = ["plan", "place", "move_pins", "sync_scroll_bar", "show_scroll_bar", "redraw", "ask_columns"];

	class ReportTable extends Standard {
		// Called by the parent's constructor, before the first draw.
		initializeComponents() {
			super.initializeComponents();
			new ReportLayout(this, page_of(this.wrapper));
		}
	}

	class ReportLayout {
		constructor(table, page) {
			this.table = table;
			this.page = page;
			building = this;
			this.guard_steps();
			this.rtl = table.options.direction === "rtl";
			this.body = table.bodyScrollable;
			this.pins = [];
			table.report_layout = this;
			table.datatableWrapper.classList.add("ee-report");

			this.sheet = document.createElement("style");
			table.datatableWrapper.appendChild(this.sheet);
			this.follow_the_table();
			this.bind_scroll_bar();
			this.bind_dragging();
			this.bind_header_wheel();
			table.on("onDestroy", () => this.destroy());
		}

		/** While the table is built a failure goes up to who builds it; after that the page changes tables. */
		guard_steps() {
			for (const name of STEPS) {
				const own = this[name];
				this[name] = (...args) => {
					if (this.off) return;
					try {
						return own.apply(this, args);
					} catch (error) {
						if (building === this) throw error;
						this.give_up(error);
					}
				};
			}
		}

		give_up(error) {
			if (this.off) return;
			this.off = true;
			note_failure(this.page, error);
			// The page may be in the middle of drawing this table: it changes once that is over.
			setTimeout(() => {
				if (this.page.datatable !== this.table) return;
				rebuild(this.page);
			});
		}

		/** Rows, and none of them drawn: the table is of no use though nothing was thrown. */
		check_drawn() {
			setTimeout(() => {
				if (this.off || !this.body.isConnected || !this.body.clientHeight || this.page.datatable !== this.table) return;
				if (this.rows && this.rows.length && !this.table.datatableWrapper.querySelector(".dt-cell")) this.give_up(new Error("no cell drawn"));
			}, 1500);
		}

		get prefs() {
			return store.get(this.page.report_name);
		}

		set prefs(value) {
			store.set(this.page.report_name, value);
		}

		/** Run with the table's own steps; only this table's parts are touched, never the classes. */
		follow_the_table() {
			const { datamanager, style, bodyRenderer, cellmanager } = this.table;
			const after = (part, name, then) => {
				const own = part[name];
				if (typeof own !== "function") throw new Error(`no ${name}`);
				part[name] = function (...args) {
					const result = own.apply(part, args);
					then(result);
					return result;
				};
			};
			after(datamanager, "init", () => this.plan());
			after(bodyRenderer, "renderFooter", () => this.move_pins());
			after(style, "setBodyStyle", () => this.sync_scroll_bar());
			// The library pins columns on the left only; in a right to left page they go on the right.
			style.setStickyColumnStyle = () => this.place();
			style.updateStickyTopPositions = () => this.move_pins();

			// Copying a range and moving with the arrows skip what is not drawn.
			const in_range = cellmanager.getCellsInRange;
			cellmanager.getCellsInRange = (...args) => {
				const cells = in_range.apply(cellmanager, args);
				return cells && cells.filter(([col]) => !this.is_hidden(this.table.getColumn(col)));
			};
			for (const name of ["getLeftCell$", "getRightCell$"]) {
				const own = cellmanager[name];
				cellmanager[name] = ($cell) => {
					let next = own.call(cellmanager, $cell);
					while (next && this.is_hidden(this.table.getColumn(next.dataset.colIndex))) next = own.call(cellmanager, next);
					return next;
				};
			}
		}

		// ---- Plan: what the new data needs ----

		plan() {
			const dm = this.table.datamanager;
			this.columns = dm.getColumns().filter((col) => !STANDARD_COLUMNS.includes(col.id));
			this.rows = dm.data.map((row) =>
				Array.isArray(row) ? Object.fromEntries(this.columns.map((col, i) => [col.id, row[i]])) : row
			);
			this.needless = needless_columns(this.columns, this.rows);
			this.kinds = period_pairs(this.columns);
			const single = this.kinds ? null : single_periods(this.columns);
			this.series = this.kinds || (single ? [single] : []);
			this.series_of = new Map();
			this.series.forEach((s) => s.periods.forEach((id) => this.series_of.set(id, s)));
			this.extremes = new WeakMap();
			this.set_idle_periods();

			this.columns.forEach((col) => this.wrap_format(col));
			// The library puts texts on the left whatever the language: under a title that starts on the right.
			if (this.rtl) {
				this.columns.forEach((col) => {
					if (!col.align || col.align === "left") col.align = "right";
				});
			}
			this.set_widths();
			if (this.columns[0]) this.columns[0].sticky = true;
			this.choose();
			this.use_spare_room();
			this.draw_bar();
		}

		/** A period is idle when none of its measures has anything. */
		set_idle_periods() {
			if (!this.series.length || !this.rows.length) return;
			const ids = this.series[0].periods;
			const rows = this.rows.map((row) =>
				Object.fromEntries(ids.map((id, i) => [id, this.series.some((s) => row[s.periods[i]]) ? 1 : 0]))
			);
			for (const id of idle_periods(ids, rows)) {
				const i = ids.indexOf(id);
				this.series.forEach((s) => this.needless.set(s.periods[i], "empty"));
			}
		}

		/** Which columns are not drawn: the needless ones, the measure not chosen, and what the user took
		 * off, less what the user asked for. */
		choose() {
			const prefs = this.prefs;
			this.hidden = new Set(this.needless.keys());
			(prefs.show || []).forEach((id) => this.hidden.delete(id));
			(prefs.hide || []).forEach((id) => this.hidden.add(id));
			if (this.columns[0]) this.hidden.delete(this.columns[0].id);

			this.other_kind = new Set();
			this.kind = null;
			if (this.kinds) {
				const money = this.kinds.findIndex((k) => k.fieldtype === "Currency");
				const wanted = prefs.kind === undefined ? (money < 0 ? "all" : money) : prefs.kind;
				this.kind = wanted === "all" || !this.kinds[wanted] ? "all" : wanted;
				if (this.kind !== "all") {
					this.kinds.forEach((kind, i) => {
						if (i !== this.kind) [...kind.periods, ...kind.totals].forEach((id) => this.other_kind.add(id));
					});
				}
			}
		}

		is_hidden(col) {
			return !!col && !!this.hidden && (this.hidden.has(col.id) || this.other_kind.has(col.id));
		}

		wrap_format(col) {
			const own = col.format;
			const series = this.series_of.get(col.id);
			const trims = col.fieldtype === "Float" && !String(col.options || "").trim();
			const signs = this.rtl && NUMERIC.includes(col.fieldtype);
			if (!own || (!series && !trims && !signs)) return;
			col.format = (value, row, column, data, filter) => {
				const html = own(value, row, column, data, filter);
				if (typeof html !== "string" || this.off) return html;
				try {
					let better = html;
					if (trims) better = this.without_needless_decimals(better, value, col);
					if (signs && value < 0) better = keep_minus_in_front(better);
					const mark = series && data && this.mark(series, data, value);
					return mark ? `<span class="ee-mark ee-${mark}"></span>${better}` : better;
				} catch (error) {
					if (building === this) throw error;
					this.give_up(error);
					return html;
				}
			};
		}

		without_needless_decimals(html, value, col) {
			if (typeof value !== "number") return html;
			// The same precision Frappe's Float formatter shows.
			const precision = col.precision || cint(frappe.boot.sysdefaults && frappe.boot.sysdefaults.float_precision) || null;
			const full = format_number(value, null, precision);
			const decimal = get_number_format_info(get_number_format()).decimal_str;
			return replace_number(html, full, trim_decimals(full, decimal));
		}

		mark(series, data, value) {
			if (typeof value !== "number" || !value) return null;
			let seen = this.extremes.get(data);
			if (!seen) this.extremes.set(data, (seen = new Map()));
			if (!seen.has(series)) seen.set(series, extremes(data, series.periods));
			const range = seen.get(series);
			if (!range) return null;
			return value === range.max ? "high" : value === range.min ? "low" : null;
		}

		// ---- Widths ----

		set_widths() {
			const font = getComputedStyle(this.table.datatableWrapper);
			const canvas = (ReportLayout.canvas = ReportLayout.canvas || document.createElement("canvas"));
			const context = canvas.getContext("2d");
			const template = document.createElement("template");
			const measure = (text, bold) => {
				context.font = `${bold ? "bold" : "normal"} ${font.fontSize} ${font.fontFamily}`;
				return context.measureText(text).width;
			};
			const width_of = (html, bold) => {
				template.innerHTML = html === null || html === undefined ? "" : String(html);
				const text = template.content.textContent.replace(/\s+/g, " ").trim();
				const extras = template.content.querySelector("input, svg, img, .indicator, .indicator-pill") ? 22 : 0;
				return measure(text, bold) + extras;
			};

			const table_rows = this.table.datamanager.getRows();
			const step = Math.max(1, Math.ceil(this.rows.length / MAX_MEASURED_ROWS));
			const cut = new Map();
			// On a phone the first column gives way, so it can stay in place beside the others.
			const room = Math.max(this.page.$report.width(), 260);
			this.columns.forEach((col, position) => {
				const numeric = NUMERIC.includes(col.fieldtype);
				const tree = position === 0 && this.table.options.treeView;
				const shown = (value, i) => {
					try {
						return col.format(value, table_rows[i], col, this.rows[i]);
					} catch (e) {
						return value;
					}
				};

				// The few longest values are formatted and measured, not every cell.
				const longest = [];
				const seen = new Set();
				let sum = 0;
				for (let i = 0; i < this.rows.length; i++) {
					const value = this.rows[i][col.id];
					if (typeof value === "number") sum += value;
					if (i % step || is_blank(value)) continue;
					const length = String(typeof value === "number" ? +value.toFixed(3) : value).length + (tree ? 3 * (this.rows[i].indent || 0) : 0);
					if (longest.length === MEASURED && length <= longest[MEASURED - 1].length) continue;
					if (seen.has(value) && !tree) continue;
					seen.add(value);
					if (longest.length < MEASURED) longest.push({ i, length });
					else longest[MEASURED - 1] = { i, length };
					longest.sort((a, b) => b.length - a.length);
				}
				let content = 0;
				for (const { i } of longest) {
					const indent = tree ? 20 * (this.rows[i].indent || 0) + 24 : 0;
					content = Math.max(content, width_of(shown(this.rows[i][col.id], i), !!this.rows[i].bold || tree) + indent);
				}
				if (this.table.options.showTotalRow && SUMMED.includes(col.fieldtype) && !col.disable_total) {
					content = Math.max(content, width_of(shown(sum, 0), true));
				}

				const cap = position === 0 ? Math.min(tree ? WIDTH.tree : WIDTH.first, room * 0.42) : numeric ? Infinity : WIDTH.text;
				const header = header_width(col.name, (text) => measure(text, true)) + HEADER_PADDING;
				col.width = Math.ceil(Math.max(Math.min(content * 1.03 + CELL_PADDING, cap), header, numeric ? WIDTH.number : WIDTH.min));
				const more = Math.ceil(content * 1.03 + CELL_PADDING) - col.width;
				if (more > 0) cut.set(col, more);
			});
			this.cut = cut;
		}

		/** Texts longer than their column's limit take the room the table leaves empty. */
		use_spare_room() {
			const drawn = this.columns.filter((col) => !this.is_hidden(col));
			const number = this.table.style.getRowIndexColumnWidth() + 2;
			let spare = this.page.$report.width() - 12 - number - drawn.reduce((sum, col) => sum + col.width + 1, 0);
			for (const col of drawn) {
				if (spare <= 0) break;
				const more = Math.min(this.cut.get(col) || 0, spare);
				col.width += more;
				spare -= more;
			}
		}

		// ---- Place: what is drawn, and what stays in place ----

		place() {
			if (!this.hidden) return;
			const scope = `.${this.table.style.scopeClass}`;
			const all = this.table.datamanager.getColumns();
			const rules = all
				.filter((col) => this.is_hidden(col))
				.map((col) => `${scope} .dt-cell--col-${col.colIndex}{display:none}`);
			this.sheet.textContent = rules.join("\n");

			const drawn = [];
			let at = 0;
			for (const col of all) {
				const cell = this.table.style.getColumnHeaderElement(col.colIndex);
				if (!cell || this.is_hidden(col)) continue;
				const width = cell.getBoundingClientRect().width;
				drawn.push({ col, at, width });
				at += width;
			}
			const viewport = this.body.clientWidth;
			const start_side = this.rtl ? "right" : "left";
			const end_side = this.rtl ? "left" : "right";
			this.pins = [];
			if (at > viewport + 1) {
				let used = 0;
				for (const item of drawn.filter((d) => d.col.sticky)) {
					// On a narrow screen the pinned columns must leave room for the rest.
					if (used + item.width > viewport * 0.6) break;
					this.pins.push({ side: "start", index: item.col.colIndex, at: item.at, offset: used, width: item.width });
					used += item.width;
				}
				const named = this.pins.some((pin) => pin.index === this.columns[0].colIndex);
				const totals = new Set(!named ? [] : this.series.flatMap((s) => s.totals));
				let end = 0;
				for (const item of drawn.slice().reverse()) {
					if (!totals.has(item.col.id) || used + end + item.width > viewport * 0.6) break;
					this.pins.push({ side: "end", index: item.col.colIndex, at: item.at, offset: end, width: item.width });
					end += item.width;
				}
			}

			rules.push(`${scope} .dt-cell--sticky{position:relative;left:auto;right:auto}`);
			const last = {};
			for (const pin of this.pins) {
				const side = pin.side === "start" ? start_side : end_side;
				rules.push(`${scope} .dt-scrollable .dt-cell--col-${pin.index}{position:sticky;${side}:${pin.offset}px;z-index:2}`);
				rules.push(`${scope} .dt-header .dt-cell--col-${pin.index},${scope} .dt-footer .dt-cell--col-${pin.index}{z-index:4}`);
				last[pin.side] = pin;
			}
			// The header and the total row run on beside the rows' scroll bar: covered past a pinned total.
			const beside = this.body.offsetWidth - viewport;
			if (last.end && beside > 0) {
				const cell = `.dt-cell--col-${this.pins.find((pin) => pin.side === "end").index}::after`;
				rules.push(
					`${scope} .dt-header ${cell},${scope} .dt-footer ${cell}{content:"";position:absolute;top:0;bottom:0;` +
						`${end_side}:-${beside + 1}px;width:${beside + 1}px;background:var(--dt-header-cell-bg)}`
				);
			}
			for (const side of Object.keys(last)) {
				const inner = (side === "start") === this.rtl ? "left" : "right";
				rules.push(
					`${scope} .dt-cell--col-${last[side].index}::before{content:"";position:absolute;top:0;bottom:0;${inner}:-7px;width:6px;` +
						`pointer-events:none;background:linear-gradient(to ${inner},var(--ee-report-shadow),transparent)}`
				);
			}
			this.sheet.textContent = rules.join("\n");
			this.move_pins();
		}

		/** The header and the total row are moved with the body, so what is pinned in them is moved back. */
		move_pins() {
			const scrolled = Math.abs(this.body.scrollLeft);
			const viewport = this.body.clientWidth;
			const { header, footer } = this.table;
			for (const part of [header, footer]) {
				part.querySelectorAll("[data-ee-pinned]").forEach((cell) => {
					cell.style.transform = "";
					cell.removeAttribute("data-ee-pinned");
				});
				for (const pin of this.pins) {
					const shift = pin_shift(pin, scrolled, viewport) * (this.rtl ? -1 : 1);
					part.querySelectorAll(`.dt-cell--col-${pin.index}`).forEach((cell) => {
						cell.style.transform = shift ? `translateX(${shift}px)` : "";
						cell.setAttribute("data-ee-pinned", "");
					});
				}
			}
		}

		redraw() {
			this.choose();
			this.place();
			this.table.style.setBodyStyle();
			this.draw_bar();
		}

		// ---- Scrolling sideways ----

		/** A scroll bar that stays at the bottom of the window while the table's own is further down. */
		bind_scroll_bar() {
			this.page.$report.nextAll(".ee-report-scroll").remove();
			this.$scroll = $(`<div class="ee-report-scroll" dir="${this.rtl ? "rtl" : "ltr"}"><div></div></div>`).insertAfter(this.page.$report);
			const bar = this.$scroll[0];
			const follow = (from, to) => () => {
				if (Math.abs(from.scrollLeft - to.scrollLeft) > 1) to.scrollLeft = from.scrollLeft;
			};
			bar.addEventListener("scroll", follow(bar, this.body));
			this.body.addEventListener("scroll", follow(this.body, bar));

			this.in_view = { table: false, end: false };
			this.observer = new IntersectionObserver((entries) => {
				for (const entry of entries) this.in_view[entry.target === this.body ? "table" : "end"] = entry.isIntersecting;
				this.show_scroll_bar();
			});
			this.observer.observe(this.body);
			this.observer.observe(this.table.footer);
			// The window or the desk's sidebar changed the width.
			let width = this.page.$report[0].clientWidth;
			const refit = frappe.utils.debounce(() => {
				if (!this.body.isConnected) return;
				this.table.style.setBodyStyle();
				this.place();
				this.sync_scroll_bar();
			}, 200);
			this.resized = new ResizeObserver(() => {
				const now = this.page.$report[0].clientWidth;
				if (!now || now === width) return;
				width = now;
				refit();
			});
			this.resized.observe(this.page.$report[0]);
		}

		get overflows() {
			return this.body.scrollWidth > this.body.clientWidth + 1;
		}

		sync_scroll_bar() {
			if (!this.$scroll) return;
			const { left } = this.body.getBoundingClientRect();
			this.$scroll.css({ left: `${left + this.body.clientLeft}px`, width: `${this.body.clientWidth}px` });
			this.$scroll.children().css("width", `${this.body.scrollWidth}px`);
			this.$scroll[0].scrollLeft = this.body.scrollLeft;
			this.table.datatableWrapper.classList.toggle("ee-wide", this.overflows);
			this.show_scroll_bar();
		}

		show_scroll_bar() {
			const on = this.overflows && this.in_view.table && !this.in_view.end;
			this.$scroll.toggleClass("ee-on", on);
			// Its position is kept only while it is drawn.
			if (on) this.$scroll[0].scrollLeft = this.body.scrollLeft;
		}

		/** Dragging sideways moves the table. Up and down, or with Shift, it selects cells as before. */
		bind_dragging() {
			let drag = null;
			this.on_down = (e) => {
				const busy = e.target.closest("input, textarea, select, .dt-cell__edit, .dt-tree-node__toggle");
				if (e.button || e.shiftKey || busy || !this.overflows) return;
				drag = { x: e.clientX, y: e.clientY, from: this.body.scrollLeft, way: null };
			};
			this.on_move = (e) => {
				if (!drag) return;
				if (!(e.buttons & 1)) return void this.on_up();
				const x = e.clientX - drag.x;
				const y = e.clientY - drag.y;
				if (!drag.way && Math.hypot(x, y) > 6) drag.way = Math.abs(x) > Math.abs(y) ? "move" : "select";
				if (drag.way === "select") return;
				e.stopPropagation();
				if (drag.way !== "move") return;
				this.table.datatableWrapper.classList.add("ee-dragging");
				this.body.scrollLeft = drag.from - x;
			};
			this.on_up = () => {
				const moved = drag && drag.way === "move";
				drag = null;
				this.table.datatableWrapper.classList.remove("ee-dragging");
				if (!moved) return;
				// The click that ends a drag opens nothing.
				const stop = (e) => {
					e.stopPropagation();
					e.preventDefault();
				};
				this.body.addEventListener("click", stop, { capture: true, once: true });
				setTimeout(() => this.body.removeEventListener("click", stop, { capture: true }), 0);
			};
			this.body.addEventListener("mousedown", this.on_down);
			this.body.addEventListener("dragstart", (e) => this.overflows && e.preventDefault());
			window.addEventListener("mousemove", this.on_move, true);
			window.addEventListener("mouseup", this.on_up, true);
		}

		/** Shift and the wheel work over the header and the total row as they do over the rows. */
		bind_header_wheel() {
			const move = (e) => {
				const by = e.deltaX || (e.shiftKey ? e.deltaY : 0);
				if (!by || !this.overflows) return;
				e.preventDefault();
				this.body.scrollLeft += by;
			};
			this.table.header.addEventListener("wheel", move, { passive: false });
			this.table.footer.addEventListener("wheel", move, { passive: false });
		}

		destroy() {
			this.off = true;
			// Built half way, some of these are not there.
			if (this.observer) this.observer.disconnect();
			if (this.resized) this.resized.disconnect();
			if (this.on_move) window.removeEventListener("mousemove", this.on_move, true);
			if (this.on_up) window.removeEventListener("mouseup", this.on_up, true);
			if (this.$scroll) this.$scroll.remove();
		}

		// ---- The bar above the table ----

		draw_bar() {
			const $bar = clear_bar(this.page);
			if (this.kinds) {
				const $kinds = $('<div class="btn-group ee-kinds" role="group">').appendTo($bar);
				const add = (label, kind) =>
					$('<button type="button" class="btn btn-default btn-xs">')
						.text(label)
						.toggleClass("active", this.kind === kind)
						.attr("aria-pressed", String(this.kind === kind))
						.on("click", () => {
							this.prefs = { ...this.prefs, kind };
							this.redraw();
						})
						.appendTo($kinds);
				const types = this.kinds.map((kind) => kind.fieldtype).sort().join();
				const label = { Currency: __("Amount"), Float: __("Quantity") };
				this.kinds.forEach((kind, i) => add(types === "Currency,Float" ? label[kind.fieldtype] : kind.label, i));
				add(__("Both"), "all");
			}

			const away = [...this.needless.keys()].filter((id) => this.hidden.has(id) && !this.other_kind.has(id));
			if (away.length) {
				$('<span class="ee-away text-muted">')
					.text(__("Empty or repeated columns not shown: {0}", [away.length]))
					.appendTo($bar);
				button(__("Show them"), () => {
					const prefs = this.prefs;
					this.prefs = { ...prefs, show: [...new Set([...(prefs.show || []), ...away])] };
					this.redraw();
				}).appendTo($bar);
			}
			$('<span class="ee-space">').appendTo($bar);
			button(__("Choose columns"), () => this.ask_columns(), "columns-3").appendTo($bar);
			button(__("Standard table"), () => switch_view(this.page, true)).appendTo($bar);
		}

		ask_columns() {
			const listed = this.columns.slice(1).filter((col) => !this.other_kind.has(col.id));
			const dialog = new frappe.ui.Dialog({
				title: __("Choose columns"),
				fields: [
					{
						fieldname: "columns",
						fieldtype: "MultiCheck",
						columns: 2,
						sort_options: false,
						select_all: true,
						options: listed.map((col) => ({
							label: frappe.utils.escape_html(col.name),
							value: col.id,
							checked: !this.hidden.has(col.id),
						})),
					},
					{
						fieldname: "note",
						fieldtype: "HTML",
						options: `<p class="text-muted small">${__("Only this table changes. Export and print keep every column.")}</p>`,
					},
				],
				primary_action_label: __("Apply"),
				primary_action: () => {
					const wanted = new Set(dialog.fields_dict.columns.get_checked_options());
					const ids = listed.map((col) => col.id);
					this.prefs = {
						...this.prefs,
						show: ids.filter((id) => wanted.has(id) && this.needless.has(id)),
						hide: ids.filter((id) => !wanted.has(id) && !this.needless.has(id)),
					};
					dialog.hide();
					this.redraw();
				},
				secondary_action_label: __("Back to automatic"),
				secondary_action: () => {
					const { kind } = this.prefs;
					this.prefs = kind === undefined ? {} : { kind };
					dialog.hide();
					this.redraw();
				},
			});
			dialog.show();
		}
	}

	function button(label, action, icon) {
		const $button = $('<button type="button" class="btn btn-default btn-xs">').on("click", action);
		if (icon) $button.append(frappe.utils.icon(icon, "xs"), " ");
		return $button.append($("<span>").text(label));
	}

	/** The bar sits right before the table, and goes with it when the page hides the table. */
	function clear_bar(page) {
		let $bar = page.$report.prev(".ee-report-bar");
		if (!$bar.length) $bar = $('<div class="ee-report-bar">').insertBefore(page.$report);
		return $bar.empty();
	}

	const wants_standard = () => !!store.get(GENERAL).standard;

	function switch_view(page, standard) {
		store.set(GENERAL, { standard });
		if (!standard) failed.delete(page.report_name);
		rebuild(page);
	}

	function rebuild(page) {
		try {
			if (page.datatable) page.datatable.destroy();
		} catch (e) {
			// A table that failed may not close well; the new one takes its place.
		}
		page.datatable = null;
		page.render_datatable();
	}

	/** The readable table, or null when it cannot be built here. */
	function build(page, args) {
		building = null;
		try {
			const table = new ReportTable(...args);
			const layout = building;
			// Frappe's table has no such step any more: it is its own table already.
			if (layout) layout.check_drawn();
			return table;
		} catch (error) {
			note_failure(page, error);
			try {
				if (building) building.destroy();
				clear_bar(page);
			} catch (e) {
				// nothing left to clear
			}
			return null;
		} finally {
			building = null;
		}
	}

	root.DataTable = new Proxy(Standard, {
		construct(target, args, new_target) {
			const page = page_of(args[0]);
			if (!page) return Reflect.construct(target, args, new_target);
			if (!wants_standard()) {
				const table = failed.has(page.report_name) ? null : build(page, args);
				if (table) return table;
				clear_bar(page);
				return Reflect.construct(target, args);
			}
			clear_bar(page).append('<span class="ee-space">', button(__("Readable table"), () => switch_view(page, false)));
			return Reflect.construct(target, args);
		},
	});
})(typeof window === "undefined" ? globalThis : window);
