/**
 * Minimal Chrome driver, based on the DevTools protocol. No dependency.
 * The browser can be chosen with the CHROME environment variable, and extra
 * flags given with CHROME_FLAGS (e.g. "--no-sandbox" in a container).
 * Each browser uses a temporary profile, deleted at the end, unless the
 * KEEP_PROFILE environment variable gives a directory where to keep it.
 */
"use strict";
var childProcess = require("node:child_process");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

/** Executables tried when CHROME is not set. */
var CANDIDATES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
                  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];

/**
 * Wait for a delay.
 * @param	{number}	ms	Delay in milliseconds.
 * @return	{Promise}
 */
function sleep(ms) {
	return (new Promise(function(resolve) { setTimeout(resolve, ms); }));
}

/**
 * Find the browser executable.
 * @return	{string}	Path or name of the executable.
 */
function findChrome() {
	if (process.env.CHROME)
		return (process.env.CHROME);
	for (var i = 0; i < CANDIDATES.length; i++) {
		if (!childProcess.spawnSync(CANDIDATES[i], ["--version"]).error)
			return (CANDIDATES[i]);
	}
	throw new Error("Chrome not found. Set the CHROME environment variable.");
}

/**
 * Start a headless Chrome.
 * @return	{Promise<Object>}	Object with newPage() and close() methods.
 */
async function launch() {
	var profile = fs.mkdtempSync(path.join(process.env.KEEP_PROFILE || os.tmpdir(), "mujs-test-"));
	var flags = ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0",
	             "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
	             "--disable-backgrounding-occluded-windows", "--user-data-dir=" + profile];
	if (process.env.CHROME_FLAGS)
		flags = flags.concat(process.env.CHROME_FLAGS.split(" "));
	var proc = childProcess.spawn(findChrome(), flags.concat("about:blank"), {stdio: ["ignore", "ignore", "pipe"]});
	var port = await new Promise(function(resolve, reject) {
		var err = "";
		proc.stderr.on("data", function(d) {
			err += d;
			var m = err.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//);
			if (m)
				resolve(m[1]);
		});
		proc.on("exit", function() { reject(new Error("Chrome did not start:\n" + err)); });
	});
	return ({
		newPage: function() { return (newPage(port)); },
		close: async function() {
			var ended = new Promise(function(resolve) { proc.on("exit", resolve); });
			proc.kill();
			await ended;
			if (!process.env.KEEP_PROFILE)
				fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
		}
	});
}

/**
 * Open a new tab.
 * @param	{string}	port	Port of the DevTools protocol.
 * @return	{Promise<Object>}	Object driving the tab.
 */
async function newPage(port) {
	var base = "http://127.0.0.1:" + port;
	var target = await (await fetch(base + "/json/new?about:blank", {method: "PUT"})).json();
	var ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise(function(resolve, reject) { ws.onopen = resolve; ws.onerror = reject; });
	var lastId = 0;
	var pending = {};
	var page = {
		/** Messages of the uncaught exceptions raised in the page. */
		errors: [],
		/** Send a raw protocol command. */
		send: function(method, params) {
			return (new Promise(function(resolve, reject) {
				var id = ++lastId;
				pending[id] = {resolve: resolve, reject: reject};
				ws.send(JSON.stringify({id: id, method: method, params: params || {}}));
			}));
		},
		/** Evaluate an expression in the page, and return its value. */
		eval: async function(expr) {
			var r = await page.send("Runtime.evaluate", {expression: expr, returnByValue: true, awaitPromise: true, userGesture: true});
			if (r.exceptionDetails)
				throw new Error("In page: " + (r.exceptionDetails.exception.description || r.exceptionDetails.text) + "\n" + expr);
			return (r.result.value);
		},
		/** Wait until an expression is true in the page. */
		until: async function(expr, timeout) {
			var end = Date.now() + (timeout || 4000);
			while (Date.now() < end) {
				try {
					if (await page.eval("!!(" + expr + ")"))
						return;
				} catch (e) {
					// The page may be navigating
				}
				await sleep(20);
			}
			var state = await page.eval("location.href + ' | ' + document.body.innerHTML.slice(0, 600)");
			throw new Error("Timeout: " + expr + "\nPage: " + state);
		},
		/** Load a URL natively. */
		goto: async function(url) {
			await page.send("Page.navigate", {url: url});
			await page.until("location.href === " + JSON.stringify(url) + " && document.readyState === 'complete'");
		},
		/** Close the tab. */
		close: async function() {
			ws.close();
			await fetch(base + "/json/close/" + target.id);
		}
	};
	ws.onmessage = function(m) {
		var d = JSON.parse(m.data);
		if (d.method === "Runtime.exceptionThrown") {
			var ex = d.params.exceptionDetails;
			page.errors.push((ex.exception && ex.exception.description) || ex.text);
		} else if (d.method === "Page.javascriptDialogOpening") {
			// beforeunload dialogs
			page.send("Page.handleJavaScriptDialog", {accept: true}).catch(function() {});
		} else if (pending[d.id]) {
			if (d.error)
				pending[d.id].reject(new Error(d.error.message));
			else
				pending[d.id].resolve(d.result);
			delete pending[d.id];
		}
	};
	await page.send("Page.enable");
	await page.send("Runtime.enable");
	await page.send("Page.bringToFront");
	return (page);
}

module.exports = {launch: launch, sleep: sleep};
