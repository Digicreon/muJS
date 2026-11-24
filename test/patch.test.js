"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

[false, true].forEach(function(morph) {
	var suffix = morph ? " (morphing)" : "";

	test("patch" + suffix, async function() {
		env.route("/a", env.html('<div id="one">1</div><ul id="list"><li>a</li></ul><p id="old">o</p><a id="l" href="/p" mu-mode="patch">p</a>', {title: "A", morph: morph}));
		env.route("/p", '<title mu-patch-target="title">New</title><div id="one" mu-patch-target="#one">2</div><li mu-patch-target="#list" mu-patch-mode="append">b</li>' +
		                '<p mu-patch-target="#old" mu-patch-mode="remove"></p>');
		await env.open("/a");
		await env.click("#l");
		await env.page.until("!document.querySelector('#old')");
		assert.equal(await env.text("#one"), "2");
		assert.equal(await env.text("#list"), "ab");
		assert.equal(await env.page.eval("document.title"), "New");
		assert.equal(await env.page.eval("location.pathname"), "/a");
	});

	test("scripts of a patch" + suffix, async function() {
		env.route("/a", env.html('<div id="one">1</div><div id="two"></div><a id="l" href="/p" mu-mode="patch">p</a><script>window.page = (window.page || 0) + 1;</script>', {morph: morph}));
		env.route("/p", '<div id="one" mu-patch-target="#one">2<script>window.inside = (window.inside || 0) + 1;</script></div>' +
		                '<script mu-patch-target="head" mu-patch-mode="append">window.itself = (window.itself || 0) + 1;</script>' +
		                '<div mu-patch-target="#two" mu-patch-mode="update"><script>window.upd = (window.upd || 0) + 1;</script></div>');
		await env.open("/a");
		await env.click("#l");
		await env.page.until("window.inside && window.itself && window.upd");
		assert.deepEqual(await env.page.eval("[inside, itself, upd, page]"), [1, 1, 1, 1]);
	});

	test("triggers of a patch" + suffix, async function() {
		env.route("/a", env.html('<div id="one">1</div><div id="two"></div><div id="out" mu-trigger="load" mu-url="/out" mu-mode="none"></div><a id="l" href="/p" mu-mode="patch">p</a>', {morph: morph}));
		env.route("/p", '<div id="new" mu-patch-target="#one" mu-trigger="load" mu-url="/r" mu-mode="none">2</div>' +
		                '<div mu-patch-target="#two" mu-patch-mode="after"><i mu-trigger="load" mu-url="/aft" mu-mode="none"></i></div>');
		["/out", "/r", "/aft"].forEach(function(u) { env.route(u, ""); });
		await env.open("/a");
		await env.click("#l");
		await env.received("/aft");
		await env.sleep(150);
		assert.equal(env.requests("/r").length, 1);
		assert.equal(env.requests("/aft").length, 1);
		assert.equal(env.requests("/out").length, 0);
	});
});

test("patch history", async function() {
	env.route("/a", env.html('<div id="one">1</div><a id="l" href="/p" mu-mode="patch" mu-patch-history="true">p</a>'));
	env.route("/p", '<div id="one" mu-patch-target="#one">2</div>');
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/p'");
});

test("an unknown patch target does not block the other ones", async function() {
	env.route("/a", env.html('<div id="one">1</div><a id="l" href="/p" mu-mode="patch">p</a>'));
	env.route("/p", '<div mu-patch-target="#unknown">x</div><div id="one" mu-patch-target="#one">2</div>');
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#one').textContent === '2'");
});

test("server-sent events", async function() {
	var open = 0;
	env.route("/a", env.html('<div id="d"><div mu-trigger="load" mu-method="sse" mu-url="/sse" mu-mode="patch"></div></div><ul id="list"></ul><a id="l" href="/b" mu-mode="remove" mu-target="#d">x</a>'));
	env.route("/b", "");
	env.route("/sse", {stream: function(res) {
		open++;
		res.on("close", function() { open--; });
		res.writeHead(200, {"Content-Type": "text/event-stream"});
		res.write('data: <li mu-patch-target="#list" mu-patch-mode="append">1</li>\n\n');
		setTimeout(function() { res.write('data: <li mu-patch-target="#list" mu-patch-mode="append">2</li>\n\n'); }, 100);
	}});
	await env.open("/a");
	await env.page.until("document.querySelector('#list').textContent === '12'");
	assert.equal(open, 1);
	await env.click("#l");
	await env.page.until("!document.querySelector('#d')");
	await env.sleep(200);
	assert.equal(open, 0);
});
