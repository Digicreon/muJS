"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

/** Record the mu:fetch-error events. */
var RECORD = "window.errs = []; document.addEventListener('mu:fetch-error', function(e) { errs.push(e.detail); if (window.block) e.preventDefault(); }); 0";

test("a link to a missing page falls back to native navigation", async function() {
	env.route("/a", env.html('<a id="l" href="/missing">b</a>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#notfound')");
	assert.equal(await env.page.eval("location.pathname"), "/missing");
	assert.equal(await env.sameDocument(), false);
});

test("a redirection to another origin falls back to native navigation", async function() {
	env.route("/a", env.html('<a id="l" href="/r">b</a>'));
	env.route("/r", {status: 302, headers: {Location: env.otherOrigin + "/b"}});
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.host.indexOf('localhost') === 0 && document.querySelector('#b')");
});

test("a redirection to another origin allowing CORS falls back to native navigation", async function() {
	env.route("/a", env.html('<a id="l" href="/r">b</a>'));
	env.route("/r", {status: 302, headers: {Location: env.otherOrigin + "/b"}});
	env.route("/b", {headers: {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}, body: env.html('<p id="b">B</p>')});
	await env.open("/a");
	await env.click("#l");
	await env.page.until("location.host.indexOf('localhost') === 0 && document.querySelector('#b')");
});

test("the back button to a page in error falls back to native navigation", async function() {
	var status = 200;
	env.route("/a", env.html('<a id="l" href="/b">b</a>', {init: {prefetchTtl: 0}}));
	env.route("/b", function() { return ({status: status, body: env.html('<p id="b">B</p><a id="l2" href="/c">c</a>', {mu: false, title: "native" + status})}); });
	env.route("/c", env.html('<p id="c">C</p>', {mu: false}));
	await env.open("/a");
	await env.click("#l");
	await env.page.until("document.querySelector('#l2')");
	await env.click("#l2");
	await env.page.until("document.querySelector('#c')");
	status = 500;
	await env.page.eval("history.back()");
	await env.page.until("location.pathname === '/b' && document.title === 'native500'");
	assert.equal(await env.sameDocument(), false);
	assert.equal(await env.page.eval("history.length"), 4);
});

test("the fallback can be prevented, and the event gives the context", async function() {
	env.route("/a", env.html('<a id="l" href="/missing">b</a>'));
	await env.open("/a");
	await env.page.eval(RECORD + "; window.block = true");
	await env.click("#l");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.ok(await env.sameDocument());
	assert.deepEqual(await env.page.eval("[errs[0].status, errs[0].url, errs[0].config.mode, errs[0].sourceElement.id]"), [404, "/missing", "replace", "l"]);
});

test("the fallback can be disabled", async function() {
	env.route("/a", env.html('<a id="l" href="/missing">b</a><form action="/p" method="post"><button>x</button></form>', {init: {errorFallback: false}}));
	env.route("/p", {status: 422, body: env.html('<p id="p">P</p>')});
	await env.open("/a");
	await env.page.eval(RECORD);
	await env.click("#l");
	await env.page.until("errs.length === 1");
	await env.click("button");
	await env.page.until("errs.length === 2");
	await env.sleep(150);
	assert.ok(await env.sameDocument());
	assert.equal(await env.page.eval("!!document.querySelector('#p')"), false);
});

["mu-history=\"false\"", "mu-mode=\"append\" mu-target=\"#t\"", "mu-mode=\"patch\"", "mu-mode=\"none\"", "mu-mode=\"remove\" mu-target=\"#t\"", "mu-method=\"delete\" mu-mode=\"remove\" mu-target=\"#t\"", "mu-method=\"post\""].forEach(function(attrs) {
	test("no fallback for a link with " + attrs, async function() {
		env.route("/a", env.html('<a id="l" href="/missing" ' + attrs + '>b</a><p id="t">T</p>'));
		await env.open("/a");
		await env.page.eval(RECORD);
		await env.click("#l");
		await env.page.until("errs.length === 1");
		await env.sleep(150);
		assert.ok(await env.sameDocument());
		assert.equal(await env.text("#t"), "T");
	});
});

test("no fallback for triggers", async function() {
	env.route("/a", env.html('<div mu-trigger="focus" mu-url="/missing" id="d"></div>'));
	await env.open("/a");
	await env.page.eval(RECORD);
	await env.fire("#d", "focus");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.ok(await env.sameDocument());
});

test("no fallback when the browser is offline", async function() {
	env.route("/a", env.html('<a id="l" href="/b">b</a>'));
	await env.open("/a");
	await env.page.eval(RECORD);
	await env.page.send("Network.enable");
	await env.page.send("Network.emulateNetworkConditions", {offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
	await env.click("#l");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.ok(await env.sameDocument());
});

test("no fallback when the page is being left", async function() {
	env.route("/a", env.html('<a id="l" href="/slow">b</a>'));
	env.route("/slow", {delay: 1500, body: env.html("slow")});
	env.route("/native", {delay: 300, body: env.html('<p id="n">N</p>')});
	await env.open("/a");
	await env.click("#l");
	await env.sleep(50);
	await env.page.eval("location.href = '/native'; 0");
	await env.page.until("document.querySelector('#n')");
	await env.sleep(200);
	assert.equal(await env.page.eval("location.pathname"), "/native");
});

[422, 500].forEach(function(status) {
	test("the HTML response to a form is displayed (" + status + ")", async function() {
		env.route("/a", env.html('<form action="/p" method="post"><input name="b"><button>x</button></form>'));
		env.route("/p", {status: status, body: env.html('<p id="p">Error</p>')});
		await env.open("/a");
		await env.page.eval(RECORD);
		await env.click("button");
		await env.page.until("document.querySelector('#p')");
		assert.equal(await env.page.eval("errs[0].status"), status);
		assert.equal(await env.page.eval("location.pathname"), "/a");
		assert.ok(await env.sameDocument());
	});
});

test("the response to a form is displayed even if a listener reads it", async function() {
	env.route("/a", env.html('<form action="/p" method="post"><button>x</button></form>'));
	env.route("/p", {status: 422, body: env.html('<p id="p">Error</p>')});
	await env.open("/a");
	await env.page.eval("document.addEventListener('mu:fetch-error', function(e) { e.detail.response.text().then(function(t) { window.read = t.length; }); }); 0");
	await env.click("button");
	await env.page.until("document.querySelector('#p') && window.read > 0");
});

test("the display of the response to a form can be prevented", async function() {
	env.route("/a", env.html('<form action="/p" method="post"><button>x</button></form>'));
	env.route("/p", {status: 422, body: env.html('<p id="p">Error</p>')});
	await env.open("/a");
	await env.page.eval(RECORD + "; window.block = true");
	await env.click("button");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.equal(await env.page.eval("!!document.querySelector('#p')"), false);
});

test("the response to a form targeting a fragment", async function() {
	var form = '<div id="f"><form action="/p" method="post" mu-target="#f" mu-source="#f"><button>x</button></form></div>';
	var answer = env.html('<div id="f">Invalid</div>');
	env.route("/a", env.html('<p id="out">out</p>' + form));
	env.route("/p", function() { return ({status: 422, body: answer}); });
	await env.open("/a");
	await env.click("button");
	await env.page.until("document.querySelector('#f').textContent === 'Invalid'");
	assert.equal(await env.text("#out"), "out");
	// Page without the fragment: the whole body is replaced
	answer = env.html('<p id="crash">Crash</p>');
	await env.open("/a");
	await env.click("button");
	await env.page.until("document.querySelector('#crash')");
	assert.equal(await env.page.eval("!!document.querySelector('#out')"), false);
	assert.equal(await env.page.eval("document.querySelector('#crash').parentNode === document.body && document.querySelectorAll('body').length === 1"), true);
});

test("the patch response to a form in error", async function() {
	env.route("/a", env.html('<div id="m"></div><form action="/p" method="post" mu-mode="patch"><button>x</button></form>'));
	env.route("/p", {status: 422, body: '<div id="m" mu-patch-target="#m">Invalid</div>'});
	await env.open("/a");
	await env.click("button");
	await env.page.until("document.querySelector('#m').textContent === 'Invalid'");
});

test("a non-HTML error response to a form is not displayed", async function() {
	env.route("/a", env.html('<p id="a">A</p><form action="/p" method="post"><button>x</button></form>'));
	env.route("/p", {status: 422, headers: {"Content-Type": "application/json"}, body: "{}"});
	await env.open("/a");
	await env.page.eval(RECORD);
	await env.click("button");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.equal(await env.text("#a"), "A");
	assert.equal(env.requests("/p").length, 1);
});

test("a form in error with another mode is not displayed", async function() {
	env.route("/a", env.html('<div id="t">T</div><form action="/p" method="post" mu-mode="append" mu-target="#t"><button>x</button></form>'));
	env.route("/p", {status: 422, body: "<p>Error</p>"});
	await env.open("/a");
	await env.page.eval(RECORD);
	await env.click("button");
	await env.page.until("errs.length === 1");
	await env.sleep(150);
	assert.equal(await env.text("#t"), "T");
});
