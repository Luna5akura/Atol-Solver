import http from "http";
import crypto from "crypto";
function wsConnect(port, path) {
	return new Promise((resolve, reject) => {
		const key = crypto.randomBytes(16).toString("base64");
		const req = http.request({ port, path, host: "127.0.0.1", headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Key": key, "Sec-WebSocket-Version": "13" } });
		req.on("error", reject);
		req.on("upgrade", (res, socket) => {
			const pending = {};
			let nextId = 1, buf = Buffer.alloc(0);
			const send = (obj) => {
				const payload = Buffer.from(JSON.stringify(obj), "utf8");
				const len = payload.length;
				let frame;
				if (len < 126) { frame = Buffer.alloc(2 + len + 4); frame[0] = 0x81; frame[1] = 0x80 | len; payload.copy(frame, 2); }
				else { frame = Buffer.alloc(4 + len + 4); frame[0] = 0x81; frame[1] = 0x80 | 126; frame.writeUInt16BE(len, 2); payload.copy(frame, 4); }
				const mask = crypto.randomBytes(4);
				const start = frame.length - len - 4;
				for (let i = 0; i < len; i++) frame[start + 4 + i] = payload[i] ^ mask[i & 3];
				mask.copy(frame, start);
				socket.write(frame);
			};
			socket.on("data", (d) => {
				buf = Buffer.concat([buf, d]);
				while (buf.length >= 2) {
					const op = buf[0] & 0x0f, masked = buf[1] & 0x80, ln = buf[1] & 0x7f;
					let off = 2, len = ln;
					if (ln === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
					else if (ln === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
					let mkey = null;
					if (masked) { if (buf.length < off + 4) break; mkey = buf.slice(off, off + 4); off += 4; }
					if (buf.length < off + len) break;
					let payload = buf.slice(off, off + len);
					if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= mkey[i & 3];
					buf = buf.slice(off + len);
					if (op === 0x1) {
						const msg = JSON.parse(payload.toString("utf8"));
						if (msg.id !== undefined && pending[msg.id]) { pending[msg.id](msg); delete pending[msg.id]; }
					}
				}
			});
			socket.on("error", reject);
			resolve({
				send,
				raw: (method, params) => new Promise((res) => {
					const id = nextId++;
					pending[id] = (msg) => res(msg);
					send({ id, method, params });
				}),
				eval: (expr, awaitPromise) => new Promise((res) => {
					const id = nextId++;
					pending[id] = (msg) => {
						if (msg.result && msg.result.result) res(msg.result.result.value);
						else if (msg.result && msg.result.exceptionDetails) res("EXC: " + (msg.result.exceptionDetails.exception && msg.result.exceptionDetails.exception.description || ""));
						else res("RAW: " + JSON.stringify(msg).slice(0, 300));
					};
					send({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise } });
				})
			});
		});
		req.end();
	});
}
const pages = await new Promise((resolve, reject) => {
	http.get("http://127.0.0.1:9225/json", (res) => {
		let d = "";
		res.on("data", (c) => (d += c));
		res.on("end", () => resolve(JSON.parse(d)));
	}).on("error", reject);
});
const page = pages.find((p) => p.type === "page");
const ws = await wsConnect(9225, page.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, ""));
await ws.raw("Page.enable", {});
await ws.raw("Network.enable", {});
await ws.raw("Network.setCacheDisabled", { cacheDisabled: true });
await ws.raw("Page.navigate", { url: "http://localhost:8642/p.html?lookair/10/10/3w4y1g3q1f3d1j1" });
for (let i = 0; i < 60; i++) {
	await new Promise((r) => setTimeout(r, 500));
	const ready = await ws.eval('!!(window.ui && window.ui.puzzle && window.ui.puzzle.board && window.ui.puzzle.board.cell)');
	if (ready === true) break;
}
await new Promise((r) => setTimeout(r, 800));
await ws.eval("window.pzprSolverDiagnostics.enable(); window.pzprSolverDiagnostics.clear(); void 0");
// auto on
await ws.eval('(function(){ var a = document.getElementById("solver-auto"); a.checked = true; a.dispatchEvent(new Event("change")); void 0; })()');
const P = (bx, by) => ws.eval(`(function(){ var pc = ui.puzzle.painter; var r = pc.context.child.getBoundingClientRect(); var c = ui.puzzle.board.getc(${bx}, ${by}); return JSON.stringify({ x: r.left + (c.bx * pc.bw + pc.x0), y: r.top + (c.by * pc.bh + pc.y0) }); })()`);
const click = async (bx, by) => {
	const A = JSON.parse(await P(bx, by));
	await ws.raw("Input.dispatchMouseEvent", { type: "mousePressed", x: A.x, y: A.y, button: "left", buttons: 1, clickCount: 1 });
	await new Promise((r) => setTimeout(r, 50));
	await ws.raw("Input.dispatchMouseEvent", { type: "mouseReleased", x: A.x, y: A.y, button: "left", buttons: 0, clickCount: 1 });
};
// hammer: continuous edits while the 10s solves keep running, for ~40s
for (let i = 0; i < 40; i++) {
	await click(1 + (i % 10) * 2, 1 + ((i * 3) % 10) * 2);
	await new Promise((r) => setTimeout(r, 250));
}
// wait for everything to settle (last solve up to ~10s + margin)
for (let i = 0; i < 50; i++) {
	await new Promise((r) => setTimeout(r, 500));
	const st = await ws.eval('(document.getElementById("solver-status")||{textContent:""}).textContent');
	if (st && st !== "running solver from a blank answer...") break;
}
console.log("status:", await ws.eval('(document.getElementById("solver-status")||{textContent:""}).textContent'));
console.log("check:", await ws.eval(`(function(){
	var bd = window.ui.puzzle.board, dupes = [], conflicts = [], total = 0;
	for (var i = 0; i < bd.cell.length; i++) {
		var c = bd.cell[i];
		if (!c || c.isnull) continue;
		var s = c._solverState;
		var arr = Array.isArray(s) ? s : (s ? [s] : []);
		if (arr.length > 1) dupes.push(c.bx + "," + c.by + ":" + arr.length);
		var kinds = arr.map(function(e){ var it = e.item; return typeof it === "string" ? it : (it && it.kind); });
		if (kinds.indexOf("fill") >= 0 && kinds.indexOf("dot") >= 0) conflicts.push(c.bx + "," + c.by);
		total += arr.length;
	}
	return JSON.stringify({ dupes: dupes, conflicts: conflicts, total: total });
})()`));
console.log("diag types:", await ws.eval("(function(){ var m = {}; window.pzprSolverDiagnostics.get().events.forEach(function(e){ m[e.type] = (m[e.type]||0)+1; }); return JSON.stringify(m); })()"));
process.exit(0);
