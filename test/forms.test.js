"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var env = require("./lib/env.js");

/** Open a page containing a form, and submit it with its first button. */
async function submit(form, button) {
	env.route("/a", env.html(form));
	await env.open("/a");
	await env.click(button || "form button");
}

test("GET form", async function() {
	env.route("/q", env.html('<p id="q">Q</p>'));
	await submit('<form action="/q"><input name="b" value="é 2"><button name="go" value="1">x</button></form>');
	await env.page.until("document.querySelector('#q')");
	assert.equal(env.log[0].url, "/q?b=%C3%A9+2&go=1");
	assert.equal(await env.page.eval("location.search"), "?b=%C3%A9+2&go=1");
});

test("with processForms set to false, only the forms with mu=\"true\" are processed", async function() {
	env.route("/q", env.html('<p id="q">Q</p>'));
	env.route("/a", env.html('<form id="y" action="/q" mu="true"><button>x</button></form><form id="d" action="/q" data-mu="true"><button>x</button></form><form id="n" action="/q"><button>x</button></form>', {init: {processForms: false}}));
	await env.open("/a");
	assert.deepEqual(await env.page.eval("['#y', '#d', '#n'].map(function(s) { return (mu._isAllowed(document.querySelector(s))); })"), [true, true, false]);
	await env.click("#y button");
	await env.page.until("document.querySelector('#q')");
	assert.ok(await env.sameDocument());
	await env.open("/a");
	await env.click("#d button");
	await env.page.until("document.querySelector('#q')");
	assert.ok(await env.sameDocument());
	await env.open("/a");
	await env.click("#n button");
	await env.page.until("document.querySelector('#q')");
	assert.ok(!(await env.sameDocument()));
});

test("the query string of a GET form is replaced", async function() {
	env.route("/q", env.html('<p id="q">Q</p>'));
	await submit('<form action="/q?a=1&b=1#h"><input name="b" value="2"><button>x</button></form>');
	await env.page.until("document.querySelector('#q')");
	assert.equal(env.log[0].url, "/q?b=2");
	assert.equal(await env.page.eval("location.search + location.hash"), "?b=2#h");
});

test("the query string of mu-url is kept by a GET form", async function() {
	env.route("/q", env.html('<p id="q">Q</p>'));
	await submit('<form action="/native" mu-url="/q?a=1&b=1"><input name="b" value="2"><button>x</button></form>');
	await env.page.until("document.querySelector('#q')");
	assert.equal(env.log[0].url, "/q?a=1&b=2");
});

test("POST form", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	await submit('<form action="/p" method="post"><input name="b" value="2"><button name="go" value="1">x</button></form>');
	await env.page.until("document.querySelector('#p')");
	var r = env.log[0];
	assert.equal(r.method, "POST");
	assert.equal(r.body, "b=2&go=1");
	assert.match(r.headers["content-type"], /^application\/x-www-form-urlencoded/);
	assert.equal(r.headers["x-mu-method"], "POST");
	assert.equal(await env.page.eval("location.pathname"), "/a");
});

test("multipart form", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	await submit('<form action="/p" method="post" enctype="multipart/form-data"><input name="b" value="2"><button>x</button></form>');
	await env.page.until("document.querySelector('#p')");
	assert.match(env.log[0].headers["content-type"], /^multipart\/form-data/);
	assert.match(env.log[0].body, /name="b"\r\n\r\n2\r\n/);
});

test("mu-method on a form", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	await submit('<form action="/p" mu-method="put"><input name="b" value="2"><button>x</button></form>');
	await env.page.until("document.querySelector('#p')");
	assert.equal(env.log[0].method + " " + env.log[0].body, "PUT b=2");
});

test("POST/redirect/GET changes the URL", async function() {
	env.route("/p", {status: 303, headers: {Location: "/b"}});
	env.route("/b", env.html('<p id="b">B</p>'));
	await submit('<form action="/p" method="post"><button>x</button></form>');
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("location.pathname"), "/b");
	assert.ok(await env.sameDocument());
});

test("attributes of the submit button", async function() {
	env.route("/alt", env.html('<p id="p">P</p>'));
	await submit('<form action="/orig"><input name="b" value="2"><button formaction="/alt" formmethod="post" formenctype="multipart/form-data">x</button></form>');
	await env.page.until("document.querySelector('#p')");
	assert.equal(env.log[0].method + " " + env.log[0].path, "POST /alt");
	assert.match(env.log[0].headers["content-type"], /^multipart\/form-data/);
});

test("formtarget and formaction to another origin are left to the browser", async function() {
	env.route("/a", env.html('<form action="/orig"><button id="t" formtarget="_blank">x</button><button id="o" formaction="https://example.com/">x</button></form>'));
	await env.open("/a");
	await env.page.eval("window.prevented = []; window.addEventListener('submit', function(e) { prevented.push(e.defaultPrevented); e.preventDefault(); }); 0");
	await env.click("#t");
	await env.click("#o");
	assert.deepEqual(await env.page.eval("prevented"), [false, false]);
	assert.equal(env.log.length, 0);
});

test("a dialog form is left to the browser", async function() {
	env.route("/a", env.html('<dialog open><form method="dialog" action="/x"><button>x</button></form></dialog>'));
	await env.open("/a");
	await env.click("button");
	await env.sleep(150);
	assert.equal(await env.page.eval("document.querySelector('dialog').open"), false);
	assert.equal(env.log.length, 0);
});

test("requestSubmit() does not send a previously clicked button", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	env.route("/a", env.html('<form action="/p" method="post"><input name="b" value="2"><button name="go" value="1">x</button></form>'));
	await env.open("/a");
	await env.page.eval("var once = function(e) { e.preventDefault(); document.removeEventListener('submit', once, true); }; document.addEventListener('submit', once, true); 0");
	await env.click("button");
	await env.page.eval("document.querySelector('form').requestSubmit()");
	await env.page.until("document.querySelector('#p')");
	assert.equal(env.log[0].body, "b=2");
});

test("a submission already handled by another script is ignored", async function() {
	env.route("/a", env.html('<form action="/p" method="post"><button>x</button></form>'));
	await env.open("/a");
	await env.page.eval("document.querySelector('form').addEventListener('submit', function(e) { e.preventDefault(); }); 0");
	await env.click("button");
	await env.sleep(150);
	assert.equal(env.log.length, 0);
});

test("confirmation on a form", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	env.route("/a", env.html('<form action="/p" method="post" mu-confirm="Sure?"><button>x</button></form>'));
	await env.open("/a");
	await env.page.eval("window.confirm = function(m) { window.msg = m; return (!!window.answer); }; 0");
	await env.click("button");
	await env.sleep(150);
	assert.equal(await env.page.eval("window.msg"), "Sure?");
	assert.equal(env.log.length, 0);
	assert.ok(await env.sameDocument());
	await env.page.eval("window.answer = true");
	await env.click("button");
	await env.page.until("document.querySelector('#p')");
});

test("custom validation blocks the submission", async function() {
	env.route("/p", env.html('<p id="p">P</p>'));
	env.route("/a", env.html('<form action="/p" method="post" mu-validate="check"><button>x</button></form>'));
	await env.open("/a");
	await env.page.eval("window.check = function() { return (!!window.valid); }; 0");
	await env.click("button");
	await env.sleep(200);
	assert.equal(env.log.length, 0);
	assert.ok(await env.sameDocument());
	await env.page.eval("window.valid = true");
	await env.click("button");
	await env.page.until("document.querySelector('#p')");
});

test("HTML validation", async function() {
	env.route("/a", env.html('<form action="/p" method="post"><input name="b" required><button>x</button></form>'));
	await env.open("/a");
	await env.click("button");
	await env.sleep(150);
	assert.equal(env.log.length, 0);
});

["<form action=\"/p\" method=\"post\" novalidate><input name=\"b\" required><button>x</button></form>",
 "<form action=\"/p\" method=\"post\"><input name=\"b\" required><button formnovalidate>x</button></form>"].forEach(function(form, i) {
	test("HTML validation disabled (" + (i ? "button" : "form") + ")", async function() {
		env.route("/p", env.html('<p id="p">P</p>'));
		await submit(form);
		await env.page.until("document.querySelector('#p')");
		assert.ok(await env.sameDocument());
		assert.equal(env.log[0].body, "b=");
	});
});

test("quit-page confirmation", async function() {
	env.route("/a", env.html('<form action="/p" method="post" mu-confirm-quit><input id="i" name="b"></form><a id="l" href="/b">b</a>'));
	env.route("/b", env.html('<p id="b">B</p>'));
	await env.open("/a");
	await env.page.eval("window.confirm = function() { window.asked = true; return (!!window.answer); }; 0");
	await env.type("#i", "x");
	await env.click("#l");
	await env.sleep(150);
	assert.ok(await env.page.eval("window.asked"));
	assert.equal(env.requests("/b").length, 0);
	await env.page.eval("window.answer = true");
	await env.click("#l");
	await env.page.until("document.querySelector('#b')");
	assert.equal(await env.page.eval("mu._confirmQuit"), false);
});

test("a trigger does not cancel the quit-page confirmation", async function() {
	env.route("/a", env.html('<form action="/p" method="post" mu-confirm-quit><input id="i" name="b"></form><input id="t" mu-trigger="focus" mu-url="/t" mu-target="#o" mu-mode="update"><p id="o"></p>'));
	env.route("/t", "<p>done</p>");
	await env.open("/a");
	await env.type("#i", "x");
	await env.fire("#t", "focus");
	await env.page.until("document.querySelector('#o').textContent === 'done'");
	assert.equal(await env.page.eval("mu._confirmQuit"), true);
});
