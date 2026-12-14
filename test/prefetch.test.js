"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

test("a hovered link is prefetched, and the response used on click", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.fire("#l", "mouseover");
	await env.received("/b");
	assert.equal(env.requests("/b")[0].headers["x-mu-prefetch"], "1");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(env.requests("/b").length, 1);
});

test("links that must not be prefetched", async function() {
	env.route("/a", env.html('<a class="l" href="/b" mu-prefetch="false">b</a><a class="l" href="/b" mu-method="post">b</a><a class="l" href="/b" mu-disabled>b</a><a class="l" href="/a">a</a>'));
	await env.open("/a");
	for (var i = 1; i <= 4; i++) {
		await env.fire(".l:nth-of-type(" + i + ")", "mouseover");
		await env.sleep(100);
	}
	assert.equal(env.log.length, 0);
});

test("with processLinks set to false, only the links with mu=\"true\" are prefetched", async function() {
	env.route("/a", env.html('<a id="n" href="/c">c</a><a id="y" href="/b" mu="true">b</a>', {init: {processLinks: false}}));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.fire("#n", "mouseover");
	await env.sleep(100);
	assert.equal(env.log.length, 0);
	await env.fire("#y", "mouseover");
	await env.received("/b");
	assert.equal(env.requests("/b")[0].headers["x-mu-prefetch"], "1");
});

test("a prefetched redirection sets the final URL", async function() {
	env.route("/a", env.html('<a id="l" href="/r">b</a>'));
	env.route("/r", {status: 302, headers: {Location: "/b"}});
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.fire("#l", "mouseover");
	await env.received("/b");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("location.pathname"), "/b");
	assert.equal(env.requests("/r").length, 1);
});

test("prefetch sends the mode and uses the prefix of the link", async function() {
	env.route("/a", env.html('<a id="l" href="/b" mu-prefix="/pre" mu-mode="update">b</a>'));
	env.route("/pre/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.fire("#l", "mouseover");
	await env.received("/pre/b");
	assert.equal(env.requests("/pre/b")[0].headers["x-mu-mode"], "update");
	assert.match(env.requests("/pre/b")[0].headers["accept"], /^text\/html/);
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("location.pathname"), "/b");
	assert.equal(env.log.length, 1);
});

test("links to the same URL with different modes do not share their response", async function() {
	env.route("/a", env.html('<a id="p" href="/b" mu-mode="patch">p</a><a id="l" href="/b">b</a><div id="x"></div>'));
	env.route("/b", function(r) {
		return ((r.headers["x-mu-mode"] === "patch") ? '<div id="x" mu-patch-target="#x">patched</div>' : env.html('<p id="b">B</p>'));
	});
	await env.open("/a");
	await env.fire("#p", "mouseover");
	await env.received("/b");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
});

test("the cache is emptied by a non-GET request", async function() {
	var n = 0;
	env.route("/a", env.html('<a id="l" href="/list">list</a>'));
	env.route("/list", function() {
		return (env.html('<p id="n">' + n + '</p><a id="a" href="/a2">a</a><button id="add" mu-url="/add" mu-method="post" mu-mode="none">add</button>'));
	});
	env.route("/a2", env.html('<a id="l" href="/list">list</a><button id="add" mu-url="/add" mu-method="post" mu-mode="none">add</button>'));
	env.route("/add", function() { n++; return ("ok"); });
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#n')");
	await env.click("#add");
	await env.received("/add");
	await env.sleep(50);
	await env.page.eval("mu.load('/a2'); 0");
	await env.page.until("document.querySelector('#l')");
	await env.click("#l");
	await env.page.until("document.querySelector('#n')");
	assert.equal(await env.text("#n"), "1");
});

test("an expired response is not used", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {init: {prefetchTtl: 100}}));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.fire("#l", "mouseover");
	await env.received("/b");
	await env.sleep(250);
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(env.requests("/b").length, 2);
});
