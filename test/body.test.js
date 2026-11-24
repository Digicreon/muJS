/** A <body> source is never inserted in the page: its content is inserted. */
"use strict";
var test = require("node:test");
var assert = require("node:assert");
var env = require("./lib/env.js");

var CONTENT = 'text<p class="n">1</p><p class="n" id="last">2</p><script>window.runs = (window.runs || 0) + 1;</script>' +
              '<i mu-trigger="load" mu-url="/loaded" mu-mode="none"></i>';

/** Expected children of the target. */
var EXPECTED = {
	prepend: ["P", "P", "SCRIPT", "I", "B"],
	append: ["B", "P", "P", "SCRIPT", "I"],
	update: ["P", "P", "SCRIPT", "I"],
	before: ["B"],
	after: ["B"]
};

[false, true].forEach(function(morph) {
	var label = morph ? " (morphing)" : "";
	["prepend", "append", "before", "after", "replace", "update"].forEach(function(mode) {
		test("the content of the body is inserted: " + mode + label, async function() {
			env.route("/a", env.html('<a id="l" href="/b" mu-target="#t" mu-mode="' + mode + '" mu-history="false">b</a>' +
			                         '<div id="t"><b>old</b></div><hr>', {morph: morph}));
			env.route("/b", env.html(CONTENT, {mu: false}));
			env.route("/loaded", "");
			await env.open("/a");
			await env.click("#l");
			await env.page.until("document.querySelector('#last') && window.runs");
			await env.sleep(150);
			assert.equal(await env.page.eval("document.querySelectorAll('body').length"), 1);
			assert.equal(await env.page.eval("runs"), 1);
			assert.equal(env.requests("/loaded").length, 1);
			assert.ok(await env.page.eval("document.body.textContent.indexOf('text') >= 0"));
			assert.ok(await env.page.eval("document.querySelector('#last').compareDocumentPosition(document.querySelector('body > hr')) & Node.DOCUMENT_POSITION_FOLLOWING"));
			var children = await env.page.eval("document.querySelector('#t') ? " +
			                                   "Array.from(document.querySelector('#t').children).map(function(e) { return (e.tagName); }) : null");
			assert.deepEqual(children, EXPECTED[mode] || null);
			if (mode === "before" || mode === "after") {
				var position = (mode === "before") ? "DOCUMENT_POSITION_PRECEDING" : "DOCUMENT_POSITION_FOLLOWING";
				assert.ok(await env.page.eval("document.querySelector('#t').compareDocumentPosition(document.querySelector('#last')) & Node." + position));
			}
		});
	});
	test("an empty body removes the replaced target" + label, async function() {
		env.route("/a", env.html('<a id="l" href="/b" mu-target="#t" mu-history="false">b</a><div id="t">old</div>', {morph: morph}));
		env.route("/b", env.html("", {mu: false}));
		await env.open("/a");
		await env.click("#l");
		await env.page.until("!document.querySelector('#t')");
		assert.equal(await env.page.eval("document.querySelectorAll('body').length"), 1);
	});
});

test("a source other than the body is inserted itself", async function() {
	env.route("/a", env.html('<a id="l" href="/b" mu-target="#t" mu-source="#s" mu-mode="append">b</a><div id="t"></div>'));
	env.route("/b", env.html('<p id="s">S</p>', {mu: false}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#t > #s')");
});
