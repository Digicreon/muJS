"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var env = require("./lib/env.js");

test("the ES module can be imported in Node.js", async function() {
	var mod = await import(path.join(env.ROOT, "dist/mu.mjs"));
	assert.equal(typeof mod.default.init, "function");
});

test("the ES module works in the browser", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {mu: false, head: '<script type="module">import mu from "/mu.mjs"; mu.init({transition: false}); window.ready = true;</script>'}));
	env.route("/b", env.html('<p id="b">B</p>', {mu: false}));
	await env.open("/a");
	await env.page.until("window.ready");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.ok(await env.sameDocument());
});

test("the files given in package.json exist", function() {
	var pkg = JSON.parse(fs.readFileSync(path.join(env.ROOT, "package.json")));
	[pkg.main, pkg.module, pkg.exports["."]].concat(pkg.files).forEach(function(f) {
		assert.ok(fs.existsSync(path.join(env.ROOT, f)), f);
	});
});
