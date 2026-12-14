"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

test("a link replaces the body without reloading the page", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {title: "A"}));
	env.route("/b", env.html('<p id="b">B</p>', {title: "B"}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	assert.equal(await env.text("#b"), "B");
	assert.equal(await env.page.eval("document.title"), "B");
	assert.equal(await env.page.eval("history.length"), 3);
	assert.equal(await env.page.eval("mu.getLastUrl()"), "/b");
	assert.ok(await env.sameDocument());
});

test("request headers", async function() {
	env.route("/a", env.html('<a id="l" href="/b" mu-mode="update">b</a>'));
	env.route("/b", env.html("B"));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	var h = env.requests("/b")[0].headers;
	assert.equal(h["x-requested-with"], "XMLHttpRequest");
	assert.equal(h["x-mu-mode"], "update");
	assert.match(h["accept"], /^text\/html, application\/xhtml\+xml/);
});

test("navigation with view transitions", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {init: {transition: true}}));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/b' && document.querySelector('#b')");
	assert.ok(await env.sameDocument());
});

test("navigation with morphing", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a><input id="keep">', {morph: true}));
	env.route("/b", env.html('<p id="b">B</p><input id="keep">', {morph: true}));
	await env.open("/a");
	await env.page.eval("window.node = document.querySelector('#keep'); 0");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	assert.ok(await env.page.eval("window.node === document.querySelector('#keep')"));
});

test("elements that must not be processed", async function() {
	env.route("/a", env.html(
		'<a class="no" href="https://example.com/">x</a><a class="no" href="#x">x</a><a class="no" href="/b" target="_blank">x</a>' +
		'<a class="no" href="/b" download>x</a><a class="no" href="/b" onclick="return false">x</a><a class="no" href="/b" mu-disabled>x</a>' +
		'<a class="no" href="/b" data-mu-disabled>x</a><a class="no" href="/b" mu="false">x</a><a class="no" href="mailto:a@b.c">x</a>' +
		'<form class="no"></form><form class="no" action="/b" onsubmit="return false"></form>' +
		'<a class="yes" href="/b">x</a><a class="yes" href="b">x</a><form class="yes" action="/b"></form>'));
	await env.open("/a");
	var run = "Array.from(document.querySelectorAll('SEL')).map(function(e) { return (mu._shouldProcess(e)); })";
	assert.ok((await env.page.eval(run.replace("SEL", ".no"))).every(function(v) { return (!v); }));
	assert.ok((await env.page.eval(run.replace("SEL", ".yes"))).every(function(v) { return (v); }));
});

test("with processLinks set to false, only the links with mu=\"true\" are processed", async function() {
	env.route("/a", env.html('<a id="y" href="/b" mu="true">b</a><a id="d" href="/b" data-mu="true">b</a><a id="n" href="/c">c</a>', {init: {processLinks: false}}));
	env.route("/b", env.html('<p id="b">B</p>'));
	env.route("/c", env.html('<p id="c">C</p>'));
	await env.open("/a");
	assert.deepEqual(await env.page.eval("['#y', '#d', '#n'].map(function(s) { return (mu._isAllowed(document.querySelector(s))); })"), [true, true, false]);
	await env.click("#y");
	await env.page.until("document.querySelector('#b')");
	assert.ok(await env.sameDocument());
	await env.open("/a");
	await env.click("#n");
	await env.page.until("document.querySelector('#c')");
	assert.ok(!(await env.sameDocument()));
});

test("a click already handled by another script is ignored", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	env.route("/b", env.html("B"));
	await env.open("/a");
	await env.page.eval("document.querySelector('#l').addEventListener('click', function(e) { e.preventDefault(); }); 0");
	await env.click("#l");
	await env.sleep(200);
	assert.equal(env.requests("/b").length, 0);
});

test("target and source", async function() {
	env.route("/a", env.html('<p id="out">out</p><div id="c">old</div><a id="l" href="/b" mu-target="#c" mu-source="#d">b</a>'));
	env.route("/b", env.html('<p>other</p><div id="d">new</div>', {title: "B"}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#d')");
	assert.equal(await env.text("#d"), "new");
	assert.equal(await env.text("#out"), "out");
	assert.equal(await env.page.eval("document.querySelector('#c')"), null);
	assert.equal(await env.page.eval("document.title"), "B");
});

test("relative target", async function() {
	env.route("/a", env.html('<div id="one"><p class="x">old</p></div><a class="t" href="/b" mu-target="& + .x" mu-source="#s" mu-mode="update">b</a><p class="x">old</p>'));
	env.route("/b", env.html('<p id="s">new</p>'));
	await env.open("/a");
	await env.click(".t");
	await env.page.until("document.querySelector('.t + .x').textContent === 'new'");
	assert.equal(await env.text("#one .x"), "old");
});

var MODES = {
	update: '<div id="t"><i>new</i></div>',
	prepend: '<div id="t"><b id="s"><i>new</i></b><u>old</u></div>',
	append: '<div id="t"><u>old</u><b id="s"><i>new</i></b></div>',
	before: '<b id="s"><i>new</i></b><div id="t"><u>old</u></div>',
	after: '<div id="t"><u>old</u></div><b id="s"><i>new</i></b>',
	replace: '<b id="s"><i>new</i></b>',
	remove: "",
	none: '<div id="t"><u>old</u></div>'
};
Object.keys(MODES).forEach(function(mode) {
	[false, true].forEach(function(morph) {
		test("mode " + mode + (morph ? " with morphing" : ""), async function() {
			env.route("/a", env.html('<main><div id="t"><u>old</u></div></main><a id="l" href="/b" mu-mode="' + mode + '" mu-target="#t" mu-source="#s">b</a>', {morph: morph}));
			env.route("/b", env.html('<b id="s"><i>new</i></b>'));
			await env.open("/a");
			await env.page.eval("document.addEventListener('mu:after-render', function() { window.done = true; }); 0");
			await env.click("#l");
			await env.page.until("window.done");
			assert.equal(await env.page.eval("document.querySelector('main').innerHTML"), MODES[mode]);
			var nav = (mode === "update" || mode === "replace");
			assert.equal(await env.page.eval("location.pathname"), nav ? "/b" : "/a");
		});
	});
});

test("back button restores content, title and scroll", async function() {
	env.route("/a", env.html('<p id="a" style="height: 3000px">A</p><a id="l" href="/b">b</a>', {title: "A"}));
	env.route("/b", env.html('<p id="b" style="height: 3000px">B</p>', {title: "B"}));
	await env.open("/a");
	await env.page.eval("history.scrollRestoration = 'manual'; window.scrollTo(0, 700)");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	assert.equal(await env.page.eval("window.scrollY"), 0);
	await env.page.eval("history.back()");
	await env.page.until("document.querySelector('#a')");
	assert.equal(await env.page.eval("document.title"), "A");
	assert.equal(await env.page.eval("window.scrollY"), 700);
	await env.page.eval("history.forward()");
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("document.title"), "B");
});

test("scroll is restored when mu.init() is called in the body", async function() {
	var foot = '<script src="/mu.js"></script><script>mu.init({transition: false});</script>';
	env.route("/a", env.html('<p id="a" style="height: 3000px">A</p><a id="l" href="/b">b</a>' + foot, {mu: false}));
	env.route("/b", env.html('<p id="b" style="height: 3000px">B</p>' + foot, {mu: false}));
	await env.open("/a");
	await env.page.eval("history.scrollRestoration = 'manual'; window.scrollTo(0, 700)");
	await env.click("#l");
	await env.page.until("location.pathname === '/b'");
	await env.page.eval("history.back()");
	await env.page.until("document.querySelector('#a')");
	assert.equal(await env.page.eval("window.scrollY"), 700);
});

test("mu.init() keeps the history state of other scripts", async function() {
	env.route("/a", env.html("A", {mu: false, head: '<script>history.replaceState({other: 1}, "");</script><script src="/mu.js"></script><script>mu.init();</script>'}));
	await env.open("/a");
	assert.deepEqual(await env.page.eval("history.state"), {other: 1, mu: true, url: "/a"});
});

test("redirection", async function() {
	env.route("/a", env.html('<a id="l" href="/r#part">b</a>'));
	env.route("/r", {status: 302, headers: {Location: "/b?x=1"}});
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("location.pathname + location.search + location.hash"), "/b?x=1#part");
	assert.ok(await env.sameDocument());
});

test("a new navigation cancels the previous one and keeps the progress bar", async function() {
	env.route("/a", env.html('<a id="s" href="/slow">s</a><a id="m" href="/mid">m</a>'));
	env.route("/slow", {delay: 1500, body: env.html('<p id="slow">S</p>')});
	env.route("/mid", {delay: 900, body: env.html('<p id="mid">M</p>')});
	await env.open("/a");
	await env.click("#s");
	await env.sleep(100);
	await env.click("#m");
	await env.sleep(500);
	assert.ok(await env.page.eval("!!document.querySelector('#mu-progress')"));
	await env.page.until("document.querySelector('#mid')");
	await env.sleep(1200);
	assert.equal(await env.page.eval("!!document.querySelector('#slow')"), false);
	assert.equal(await env.page.eval("!!document.querySelector('#mu-progress')"), false);
});

test("the progress bar is kept when a navigation follows another one", async function() {
	env.route("/a", env.html('<a id="f" href="/fast">f</a>'));
	env.route("/fast", env.html('<a id="s" href="/slow">s</a>'));
	env.route("/slow", {delay: 900, body: env.html("S")});
	await env.open("/a");
	await env.page.eval("document.addEventListener('mu:after-render', function() { var s = document.querySelector('#s'); if (s) setTimeout(function() { s.click(); }, 50); }); 0");
	await env.click("#f");
	await env.received("/slow");
	await env.sleep(500);
	assert.ok(await env.page.eval("!!document.querySelector('#mu-progress')"));
});

test("a link to a non-HTML document is loaded natively", async function() {
	env.route("/a", env.html('<a id="l" href="/data">b</a>'));
	env.route("/data", {headers: {"Content-Type": "text/plain"}, body: "raw data"});
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.pathname === '/data' && document.contentType === 'text/plain'");
	assert.equal(await env.sameDocument(), false);
});

test("a link to a prefetched non-HTML document is loaded natively", async function() {
	env.route("/a", env.html('<a id="l" href="/data">b</a>'));
	env.route("/data", {headers: {"Content-Type": "text/plain"}, body: "raw data"});
	await env.open("/a");
	await env.fire("#l", "mouseover");
	await env.received("/data");
	await env.sleep(100);
	await env.click("#l");
	await env.page.until("location.pathname === '/data' && document.contentType === 'text/plain'");
	assert.equal(env.requests("/data").length, 2);
});

test("a downloaded document does not replace the page", async function() {
	env.route("/a", env.html('<a id="l" href="/export">b</a><p id="a">A</p>'));
	env.route("/export", {headers: {"Content-Disposition": "attachment; filename=export.html"}, body: "<p>export</p>"});
	await env.open("/a");
	await env.click("#l");
	await env.received("/export", 2);
	await env.sleep(200);
	assert.equal(await env.text("#a"), "A");
});

test("a response without content type is processed as HTML", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	env.route("/b", {headers: {"Content-Type": null}, body: env.html('<p id="b">B</p>')});
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.ok(await env.sameDocument());
});

test("programmatic load, events and cancellation", async function() {
	env.route("/a", env.html("A"));
	env.route("/b", env.html("<p id=\"b\">foo</p>"));
	await env.open("/a");
	await env.page.eval("window.ev = []; ['before-fetch', 'before-render', 'after-render'].forEach(function(n) {" +
	                    "document.addEventListener('mu:' + n, function(e) { ev.push(n); if (n === 'before-render') e.detail.html = e.detail.html.replace('foo', 'bar'); }); }); 0");
	await env.page.eval("mu.load('/b', {history: false}); 0");
	await env.page.until("ev.length === 3");
	assert.deepEqual(await env.page.eval("ev"), ["before-fetch", "before-render", "after-render"]);
	assert.equal(await env.text("#b"), "bar");
	assert.equal(await env.page.eval("location.pathname"), "/a");
	env.log.length = 0;
	await env.page.eval("document.addEventListener('mu:before-fetch', function(e) { e.preventDefault(); }); mu.load('/b'); 0");
	await env.sleep(150);
	assert.equal(env.requests("/b").length, 0);
});

test("a hash in the URL scrolls to the anchor", async function() {
	env.route("/a", env.html('<a id="l" href="/b#far">b</a>'));
	env.route("/b", env.html('<p style="height: 3000px"></p><p id="far">F</p><p style="height: 3000px"></p>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("window.scrollY > 2000");
	assert.equal(await env.page.eval("location.hash"), "#far");
});

test("confirmation on a link", async function() {
	env.route("/a", env.html('<a id="l" href="/b" mu-confirm="Sure?">b</a>'));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.page.eval("window.confirm = function(m) { window.msg = m; return (!!window.answer); }; 0");
	await env.click("#l");
	await env.sleep(150);
	assert.equal(await env.page.eval("window.msg"), "Sure?");
	assert.equal(env.requests("/b").length, 0);
	await env.page.eval("window.answer = true");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
});
