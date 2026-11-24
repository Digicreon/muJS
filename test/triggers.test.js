"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

test("change trigger, without form", async function() {
	env.route("/a", env.html('<input id="i" name="q" mu-url="/s?k=1" mu-target="#o" mu-mode="update"><p id="o"></p>'));
	env.route("/s", "<b>found</b>");
	await env.open("/a");
	await env.type("#i", "x y");
	await env.page.until("document.querySelector('#o').textContent === 'found'");
	assert.deepEqual(Object.fromEntries(env.log[0].query), {k: "1", q: "x y"});
	assert.equal(await env.page.eval("location.pathname"), "/a");
});

test("change trigger, in a form: the query string of mu-url is kept", async function() {
	env.route("/a", env.html('<form action="/f"><input name="other" value="o"><input id="i" name="q" mu-url="/s?k=1&q=old" mu-target="#o" mu-mode="update"></form><p id="o"></p>'));
	env.route("/s", "<b>found</b>");
	await env.open("/a");
	await env.type("#i", "x");
	await env.page.until("document.querySelector('#o').textContent === 'found'");
	assert.deepEqual(Object.fromEntries(env.log[0].query), {k: "1", other: "o", q: "x"});
});

test("the value of a field without form is sent with a non-GET method", async function() {
	env.route("/a", env.html('<input id="i" name="title" mu-url="/s" mu-method="put" mu-target="#o" mu-mode="update"><p id="o"></p>'));
	env.route("/s", "saved");
	await env.open("/a");
	await env.type("#i", "é&");
	await env.page.until("document.querySelector('#o').textContent === 'saved'");
	assert.equal(env.log[0].method, "PUT");
	assert.equal(env.log[0].body, "title=%C3%A9%26");
	assert.match(env.log[0].headers["content-type"], /^application\/x-www-form-urlencoded/);
});

test("checkbox and multiple select without form", async function() {
	env.route("/a", env.html('<input type="checkbox" id="c" name="c" value="1" mu-url="/c" mu-mode="none">' +
	                         '<select multiple id="m" name="m" mu-url="/m" mu-mode="none"><option selected>a</option><option>b</option><option selected>c</option></select>'));
	env.route("/c", "");
	env.route("/m", "");
	await env.open("/a");
	await env.fire("#c", "input");
	await env.received("/c");
	await env.page.eval("document.querySelector('#c').checked = true");
	await env.fire("#c", "input");
	await env.received("/c", 2);
	await env.fire("#m", "input");
	await env.received("/m");
	assert.deepEqual(env.log.map(function(r) { return (r.url); }), ["/c", "/c?c=1", "/m?m=a&m=c"]);
});

test("debounce", async function() {
	env.route("/a", env.html('<input id="i" name="q" mu-debounce="150" mu-url="/s" mu-mode="none">'));
	env.route("/s", "");
	await env.open("/a");
	await env.type("#i", "a");
	await env.type("#i", "ab");
	await env.type("#i", "abc");
	await env.sleep(400);
	assert.deepEqual(env.log.map(function(r) { return (r.url); }), ["/s?q=abc"]);
});

test("blur trigger is fired once", async function() {
	env.route("/a", env.html('<input id="i" name="q" mu-trigger="blur" mu-url="/s" mu-mode="none">'));
	env.route("/s", "");
	await env.open("/a");
	await env.page.eval("var i = document.querySelector('#i'); i.dispatchEvent(new Event('change')); i.dispatchEvent(new Event('blur')); 0");
	await env.sleep(200);
	assert.equal(env.log.length, 1);
});

test("confirmation on a trigger", async function() {
	env.route("/a", env.html('<input id="i" name="q" mu-url="/s" mu-mode="none" mu-confirm="Sure?">'));
	await env.open("/a");
	await env.page.eval("window.confirm = function(m) { window.msg = m; return (false); }; 0");
	await env.type("#i", "a");
	await env.sleep(150);
	assert.equal(await env.page.eval("window.msg"), "Sure?");
	assert.equal(env.log.length, 0);
});

test("a late response does not overwrite a newer one", async function() {
	env.route("/a", env.html('<input id="i" name="q" mu-url="/s" mu-target="#o" mu-mode="update"><p id="o"></p>'));
	env.route("/s", function(r) {
		var q = r.query.get("q");
		return ({delay: (q === "a") ? 500 : 20, body: q});
	});
	await env.open("/a");
	await env.type("#i", "a");
	await env.sleep(60);
	await env.type("#i", "b");
	await env.page.until("document.querySelector('#o').textContent === 'b'");
	await env.sleep(700);
	assert.equal(await env.text("#o"), "b");
});

test("slow polling is still rendered", async function() {
	var n = 0;
	env.route("/a", env.html('<div mu-trigger="load" mu-repeat="100" mu-url="/s" mu-target="#o" mu-mode="update"></div><p id="o"></p>'));
	env.route("/s", function() { return ({delay: 350, body: String(++n)}); });
	await env.open("/a");
	await env.page.until("+document.querySelector('#o').textContent >= 3");
});

test("load trigger", async function() {
	env.route("/a", env.html('<div mu-trigger="load" mu-url="/s" mu-target="#o" mu-mode="update"></div><p id="o"></p>'));
	env.route("/s", "loaded");
	await env.open("/a");
	await env.page.until("document.querySelector('#o').textContent === 'loaded'");
});

test("load trigger is fired again after a navigation, with and without morphing", async function() {
	for (var morph = 0; morph < 2; morph++) {
		var body = '<a id="l" href="/b">b</a><div id="d" mu-trigger="load" mu-url="/s" mu-target="#o" mu-mode="update"></div><p id="o"></p>';
		env.route("/a", env.html(body, {morph: morph}));
		env.route("/b", env.html(body, {morph: morph}));
		env.route("/s", "loaded");
		await env.open("/a");
		await env.page.until("document.querySelector('#o').textContent === 'loaded'");
		env.log.length = 0;
		await env.click("#l");
		await env.page.until("location.pathname === '/b' && document.querySelector('#o').textContent === 'loaded'");
		await env.sleep(150);
		assert.equal(env.requests("/s").length, 1);
	}
});

test("polling stops when the element is removed", async function() {
	env.route("/a", env.html('<div id="d"><div mu-trigger="load" mu-repeat="100" mu-url="/s" mu-mode="none"></div></div><a id="l" href="/b" mu-mode="remove" mu-target="#d">x</a>'));
	env.route("/s", "");
	env.route("/b", "");
	await env.open("/a");
	await env.received("/s", 2);
	await env.click("#l");
	await env.page.until("!document.querySelector('#d')");
	await env.sleep(100);
	env.log.length = 0;
	await env.sleep(350);
	assert.equal(env.requests("/s").length, 0);
});

test("polling on its own content, at the requested rate", async function() {
	var n = 0;
	env.route("/a", env.html('<div id="d" mu-trigger="load" mu-repeat="200" mu-url="/s" mu-target="#d" mu-mode="update"></div>'));
	env.route("/s", function() { return (String(++n)); });
	await env.open("/a");
	await env.sleep(1100);
	assert.ok(n >= 4 && n <= 7, "requests: " + n);
	assert.ok(+await env.text("#d") >= 4);
});

[false, true].forEach(function(morph) {
	test("polling replacing itself, at the requested rate" + (morph ? " (morphing)" : ""), async function() {
		var n = 0;
		var el = '<div id="d" mu-trigger="load" mu-repeat="200" mu-url="/s" mu-target="#d" mu-source="#d">';
		env.route("/a", env.html(el + "</div>", {morph: morph}));
		env.route("/s", function() { return (el + (++n) + "</div>"); });
		await env.open("/a");
		await env.sleep(1100);
		assert.ok(n >= 4 && n <= 7, "requests: " + n);
		assert.ok(+await env.text("#d") >= 4);
	});
});

["none", "append", "prepend", "before", "after", "remove"].forEach(function(mode) {
	test("listeners are not duplicated by mode " + mode, async function() {
		env.route("/a", env.html('<div id="t"><input id="i" name="q" mu-url="/s" mu-mode="none"><div mu-trigger="load" mu-url="/once" mu-mode="none"></div><p id="rm"></p></div>' +
		                         '<a id="l" href="/b" mu-mode="' + mode + '" mu-target="' + (mode === "remove" ? "#rm" : "#t") + '" mu-source="p">x</a>'));
		env.route("/b", "<p>new</p>");
		env.route("/s", "");
		env.route("/once", "");
		await env.open("/a");
		await env.page.eval("document.addEventListener('mu:after-render', function(e) { if (e.detail.url === '/b') window.done = true; }); 0");
		await env.click("#l");
		await env.page.until("window.done");
		await env.type("#i", "x");
		await env.sleep(200);
		assert.equal(env.requests("/s").length, 1);
		assert.equal(env.requests("/once").length, 0);
	});
});

test("listeners are not duplicated by morphing, and follow the new attributes", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a><input id="i" name="q" mu-url="/s" mu-mode="none">', {morph: true}));
	env.route("/b", env.html('<a id="l" href="/a">b</a><input id="i" name="q" mu-url="/s2" mu-mode="none">', {morph: true}));
	env.route("/c", env.html('<input id="i" name="q" mu-trigger="focus" mu-url="/s3" mu-mode="none">', {morph: true}));
	["/s", "/s2", "/s3"].forEach(function(u) { env.route(u, ""); });
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	env.log.length = 0;
	await env.type("#i", "x");
	await env.sleep(200);
	assert.deepEqual(env.log.map(function(r) { return (r.path); }), ["/s2"]);
	await env.page.eval("mu.load('/c'); 0");
	await env.page.until("location.pathname === '/c'");
	env.log.length = 0;
	await env.type("#i", "y");
	await env.sleep(150);
	assert.equal(env.log.length, 0);
	await env.fire("#i", "focus");
	await env.received("/s3");
});

["before", "after", "append", "prepend", "replace", "update"].forEach(function(mode) {
	test("triggers of the content inserted with mode " + mode, async function() {
		env.route("/a", env.html('<div><p id="t"></p></div><a id="l" href="/b" mu-mode="' + mode + '" mu-target="#t" mu-source="#s">x</a>'));
		env.route("/b", '<section id="s" ><div mu-trigger="load" mu-url="/in" mu-mode="none"></div></section>');
		env.route("/in", "");
		await env.open("/a");
		await env.click("#l");
		await env.received("/in");
		await env.sleep(100);
		assert.equal(env.requests("/in").length, 1);
	});
});

test("trigger carried by the inserted element itself", async function() {
	env.route("/a", env.html('<p id="t"></p><a id="l" href="/b" mu-mode="after" mu-target="#t" mu-source="#s">x</a>'));
	env.route("/b", '<div id="s" mu-trigger="load" mu-url="/in" mu-mode="none"></div>');
	env.route("/in", "");
	await env.open("/a");
	await env.click("#l");
	await env.received("/in");
});
