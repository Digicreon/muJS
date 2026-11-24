"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

var COUNT = "<script>window.runs = (window.runs || 0) + 1;</script>";

test("inline body scripts are executed on navigation, except the disabled ones", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	env.route("/b", env.html(COUNT + "<script mu-disabled>window.off = 1;</script>"));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("window.runs === 1");
	assert.equal(await env.page.eval("window.off"), undefined);
});

test("external scripts are loaded once", async function() {
	var js = {headers: {"Content-Type": "text/javascript"}, body: "window.ext = (window.ext || 0) + 1;"};
	env.route("/ext.js", js);
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	env.route("/b", env.html('<a id="l" href="/a2">b</a><script src="/ext.js"></script>'));
	env.route("/a2", env.html('<p id="a2"></p><script src="/ext.js"></script>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("window.ext === 1");
	await env.click("#l");
	await env.page.until("document.querySelector('#a2')");
	await env.sleep(100);
	assert.equal(await env.page.eval("window.ext"), 1);
});

test("head scripts and styles are merged", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {head: "<style>p { color: red }</style>"}));
	env.route("/b", env.html('<a id="l" href="/c">c</a>', {head: "<style>p { color: blue }</style><script>window.h = (window.h || 0) + 1;</script>"}));
	env.route("/c", env.html('<p id="c"></p>', {head: "<style>p { color: blue }</style><script>window.h = (window.h || 0) + 1;</script>"}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("window.h === 1");
	await env.click("#l");
	await env.page.until("document.querySelector('#c')");
	assert.equal(await env.page.eval("window.h"), 1);
	assert.equal(await env.page.eval("document.head.querySelectorAll('style').length"), 2);
});

["none", "remove", "append", "prepend", "before", "after"].forEach(function(mode) {
	test("mode " + mode + " does not execute the scripts already in the page", async function() {
		env.route("/a", env.html(COUNT + '<div id="t">' + COUNT + '<p id="rm"></p></div><a id="l" href="/b" mu-mode="' + mode + '"' +
		                         (mode === "none" ? "" : ' mu-target="' + (mode === "remove" ? "#rm" : "#t") + '"') + ' mu-source="#s">b</a>'));
		env.route("/b", '<div id="s"><script>window.added = (window.added || 0) + 1;</script></div>');
		await env.open("/a");
		await env.page.eval("document.addEventListener('mu:after-render', function() { window.done = true; }); 0");
		await env.click("#l");
		await env.page.until("window.done");
		await env.sleep(50);
		assert.equal(await env.page.eval("window.runs"), 2);
		assert.equal(await env.page.eval("window.added"), (mode === "none" || mode === "remove") ? undefined : 1);
	});
});

[false, true].forEach(function(morph) {
	test("replacing a fragment by another id only executes its scripts" + (morph ? " (morphing)" : ""), async function() {
		env.route("/a", env.html(COUNT + '<div id="t"></div><a id="l" href="/b" mu-target="#t" mu-source="#s">b</a>', {morph: morph}));
		env.route("/b", env.html('<div id="s"><script>window.added = (window.added || 0) + 1;</script></div>'));
		await env.open("/a");
		await env.click("#l");
		await env.page.until("window.added");
		assert.deepEqual(await env.page.eval("[runs, added]"), [1, 1]);
	});
});

test("scripts are executed once by a navigation with morphing", async function() {
	env.route("/ext.js", {headers: {"Content-Type": "text/javascript"}, body: "window.ext = (window.ext || 0) + 1;"});
	env.route("/a", env.html('<a id="l" href="/b">b</a>' + COUNT, {morph: true}));
	env.route("/b", env.html('<p id="b"></p>' + COUNT + '<script type="text/javascript">window.added = (window.added || 0) + 1;</script>' +
	                         '<script src="/ext.js"></script><script mu-disabled>window.off = 1;</script>', {morph: true}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("window.added && window.ext");
	await env.sleep(150);
	assert.deepEqual(await env.page.eval("[runs, added, ext, typeof window.off]"), [2, 1, 1, "undefined"]);
	assert.equal(await env.page.eval("document.querySelectorAll('[mu-script-type], [type=\"mu/disarmed\"]').length"), 0);
	assert.equal(await env.page.eval("document.querySelectorAll('script[type=\"text/javascript\"]').length"), 1);
});
