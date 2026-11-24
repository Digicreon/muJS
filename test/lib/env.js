/**
 * Test environment: an HTTP server whose routes are set by each test, and a
 * browser tab. Requiring this file registers the hooks of the test runner.
 *
 * The tested file is lib/mu.js, unless the MU_FILE environment variable gives
 * another path (relative to the root of the project).
 */
"use strict";
var fs = require("node:fs");
var http = require("node:http");
var path = require("node:path");
var test = require("node:test");
var browser = require("./browser.js");

/** Root directory of the project. */
var ROOT = path.join(__dirname, "..", "..");
/** Static files available in all tests. */
var STATIC = {
	"/mu.js": path.join(ROOT, process.env.MU_FILE || "lib/mu.js"),
	"/mu.mjs": path.join(ROOT, "dist/mu.mjs"),
	"/idiomorph.js": path.join(ROOT, "test/vendor/idiomorph.min.js")
};

/** Test environment. */
var env = {
	ROOT: ROOT,
	sleep: browser.sleep,
	/** Current tab (see browser.js). */
	page: null,
	/** Requests received by the server: {method, url, path, headers, body}. */
	log: [],
	/** Routes of the current test. */
	routes: {},
	/** Base URL of the server, and the same server seen as another origin. */
	base: null,
	otherOrigin: null
};

/**
 * Build an HTML page that loads and initializes µJS in its <head>.
 * @param	{string}	body		Content of the body.
 * @param	{Object}	[opts]		Options: title, head, init (configuration), morph, mu (false: no µJS).
 * @return	{string}	HTML.
 */
env.html = function(body, opts) {
	opts = opts || {};
	var init = Object.assign({transition: false}, opts.init || {});
	var mu = (opts.mu === false) ? "" :
	         '<script src="/mu.js"></script><script>mu.init(' + JSON.stringify(init) + ");</script>";
	return ("<!DOCTYPE html><html><head><title>" + (opts.title || "Test") + "</title>" +
	        (opts.morph ? '<script src="/idiomorph.js"></script>' : "") + mu + (opts.head || "") +
	        "</head><body>" + body + "</body></html>");
};

/**
 * Set a route.
 * @param	{string}	pathname	Path.
 * @param	{string|Object|Function}	answer	HTML, or object {status, headers, body, delay, stream},
 *							or function receiving the request and returning one of them.
 */
env.route = function(pathname, answer) {
	env.routes[pathname] = answer;
};

/**
 * Open a page natively. The window is marked, to detect a later reload.
 * @param	{string}	url	Path of the page.
 */
env.open = async function(url) {
	await env.page.goto(env.base + url);
	await env.page.eval("window.__mark = true");
	env.log.length = 0;
};

/**
 * Tell if the document is still the one opened by env.open().
 * @return	{Promise<boolean>}
 */
env.sameDocument = function() {
	return (env.page.eval("window.__mark === true"));
};

/**
 * Click on an element.
 * @param	{string}	selector	CSS selector.
 */
env.click = function(selector) {
	return (env.page.eval("document.querySelector(" + JSON.stringify(selector) + ").click()"));
};

/**
 * Dispatch a bubbling event on an element.
 * @param	{string}	selector	CSS selector.
 * @param	{string}	name		Event name.
 */
env.fire = function(selector, name) {
	return (env.page.eval("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new Event(" +
	                      JSON.stringify(name) + ", {bubbles: true})); 0"));
};

/**
 * Type a value in a field (input event).
 * @param	{string}	selector	CSS selector.
 * @param	{string}	value		Value.
 */
env.type = async function(selector, value) {
	await env.page.eval("document.querySelector(" + JSON.stringify(selector) + ").value = " + JSON.stringify(value));
	await env.fire(selector, "input");
};

/**
 * Text content of an element.
 * @param	{string}	selector	CSS selector.
 * @return	{Promise<string>}
 */
env.text = function(selector) {
	return (env.page.eval("(document.querySelector(" + JSON.stringify(selector) + ") || {}).textContent"));
};

/**
 * Requests received for a path.
 * @param	{string}	pathname	Path.
 * @return	{Object[]}
 */
env.requests = function(pathname) {
	return (env.log.filter(function(r) { return (r.path === pathname); }));
};

/**
 * Wait until a number of requests has been received for a path.
 * @param	{string}	pathname	Path.
 * @param	{number}	[count]		Number of requests. Default: 1.
 */
env.received = async function(pathname, count) {
	var end = Date.now() + 4000;
	while (env.requests(pathname).length < (count || 1)) {
		if (Date.now() > end)
			throw new Error("Request not received: " + pathname + "\n" + JSON.stringify(env.log.map(function(r) { return (r.method + " " + r.url); })));
		await env.sleep(20);
	}
};

/** HTTP server. */
async function handle(req, res) {
	var url = new URL(req.url, "http://localhost");
	if (STATIC[url.pathname]) {
		res.setHeader("Content-Type", "text/javascript");
		res.end(fs.readFileSync(STATIC[url.pathname]));
		return;
	}
	var body = "";
	for await (var chunk of req)
		body += chunk;
	var entry = {method: req.method, url: req.url, path: url.pathname, query: url.searchParams, headers: req.headers, body: body};
	if (url.pathname !== "/favicon.ico")
		env.log.push(entry);
	var answer = env.routes[url.pathname];
	if (typeof answer === "function")
		answer = answer(entry);
	if (answer === undefined)
		answer = {status: 404, body: env.html("<p id=\"notfound\">Not found</p>", {title: "404", mu: false})};
	if (typeof answer === "string")
		answer = {body: answer};
	if (answer.delay)
		await env.sleep(answer.delay);
	if (answer.stream) {
		answer.stream(res);
		return;
	}
	var headers = Object.assign({"Content-Type": "text/html; charset=utf-8"}, answer.headers || {});
	if (headers["Content-Type"] === null)
		delete headers["Content-Type"];
	res.writeHead(answer.status || 200, headers);
	res.end(answer.body || "");
}

var server = http.createServer(handle);
var chrome = null;

test.before(async function() {
	await new Promise(function(resolve) { server.listen(0, "127.0.0.1", resolve); });
	env.base = "http://127.0.0.1:" + server.address().port;
	env.otherOrigin = "http://localhost:" + server.address().port;
	chrome = await browser.launch();
});
test.beforeEach(async function() {
	env.routes = {};
	env.page = await chrome.newPage();
	env.log.length = 0;
});
test.afterEach(async function() {
	if (env.page)
		await env.page.close();
	env.page = null;
});
test.after(async function() {
	if (chrome)
		await chrome.close();
	server.closeAllConnections();
	server.close();
});

module.exports = env;
