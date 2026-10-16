import http from "http";
import crypto from "crypto";
import fs from "fs";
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
await ws.raw("Page.navigate", { url: "http://localhost:8642/p.html?lookair/6/6/3e3b3g1a2e0a2c1d" });
for (let i = 0; i < 60; i++) {
	await new Promise((r) => setTimeout(r, 500));
	const ready = await ws.eval('!!(window.ui && window.ui.puzzle && window.ui.puzzle.board && window.ui.puzzle.board.cell)');
	if (ready === true) break;
}
await new Promise((r) => setTimeout(r, 1000));

async function clickSolver() {
	await ws.eval('(function(){ var b = document.getElementById("solver-run"); b.dispatchEvent(new MouseEvent("click")); return "clicked"; })()');
	for (let i = 0; i < 160; i++) {
		await new Promise((r) => setTimeout(r, 400));
		const status = await ws.eval('(document.getElementById("solver-status")||{textContent:""}).textContent');
		if (status && status !== "running solver from a blank answer..." && status !== "solver 待機中") return status;
	}
	return "timeout";
}
function snapshot() {
	return ws.eval(`(function(){
		var bd = window.ui.puzzle.board, out = [];
		for (var i = 0; i < bd.cell.length; i++) {
			var c = bd.cell[i];
			if (!c || c.isnull) continue;
			var s = c._solverState;
			if (!s) continue;
			var arr = Array.isArray(s) ? s : [s];
			var kinds = arr.map(function(e){ var it = e.item; return typeof it === 'string' ? it : (it && it.kind); });
			out.push({ id: c.id, bx: c.bx, by: c.by, kinds: kinds });
		}
		return JSON.stringify(out);
	})()`);
}

console.log("--- run 1 ---");
console.log("status:", await clickSolver());
const snap1 = JSON.parse(await snapshot());
console.log("cells with state:", snap1.length, "max entries:", Math.max(0, ...snap1.map(s => s.kinds.length)));

console.log("--- run 2 (no change) ---");
console.log("status:", await clickSolver());
const snap2 = JSON.parse(await snapshot());
console.log("cells with state:", snap2.length, "max entries:", Math.max(0, ...snap2.map(s => s.kinds.length)));
const multi = snap2.filter(s => s.kinds.length > 1);
if (multi.length) console.log("MULTI-ENTRY CELLS:", JSON.stringify(multi.slice(0, 5)));

// change a clue via physical input: edit mode, click cell (0,0), press key 4
console.log("--- edit clue (0,0): 3 -> 4 ---");
await ws.eval("ui.puzzle.setMode('edit'); void 0");
await new Promise((r) => setTimeout(r, 300));
const A = JSON.parse(await ws.eval("(function(){ var pc = ui.puzzle.painter; var r = pc.context.child.getBoundingClientRect(); var c = ui.puzzle.board.getc(1, 1); return JSON.stringify({ x: r.left + (c.bx * pc.bw + pc.x0), y: r.top + (c.by * pc.bh + pc.y0) }); })()"));
console.log("click at", A);
await ws.raw("Input.dispatchMouseEvent", { type: "mousePressed", x: A.x, y: A.y, button: "left", buttons: 1, clickCount: 1 });
await new Promise((r) => setTimeout(r, 70));
await ws.raw("Input.dispatchMouseEvent", { type: "mouseReleased", x: A.x, y: A.y, button: "left", buttons: 0, clickCount: 1 });
await new Promise((r) => setTimeout(r, 300));
console.log("qnum(0,0) after click:", await ws.eval("ui.puzzle.board.getc(1,1).qnum"));
await ws.raw("Input.dispatchKeyEvent", { type: "keyDown", key: "4", code: "Digit4", windowsVirtualKeyCode: 52, nativeVirtualKeyCode: 52 });
await new Promise((r) => setTimeout(r, 60));
await ws.raw("Input.dispatchKeyEvent", { type: "keyUp", key: "4", code: "Digit4", windowsVirtualKeyCode: 52, nativeVirtualKeyCode: 52 });
await new Promise((r) => setTimeout(r, 300));
console.log("qnum(0,0) after key:", await ws.eval("ui.puzzle.board.getc(1,1).qnum"));
console.log("url after edit:", await ws.eval("ui.puzzle.getURL(pzpr.parser.URL_PZPRV3)"));
console.log("overlay cleared after edit?", await ws.eval("(function(){ var c = ui.puzzle.board.getc(1,1); return JSON.stringify(c._solverState); })()"));
console.log("status text after edit:", await ws.eval('(document.getElementById("solver-status")||{textContent:""}).textContent'));

console.log("--- run 3 (after edit) ---");
console.log("status:", await clickSolver());
const snap3 = JSON.parse(await snapshot());
console.log("cells with state:", snap3.length, "max entries:", Math.max(0, ...snap3.map(s => s.kinds.length)));
const multi3 = snap3.filter(s => s.kinds.length > 1);
if (multi3.length) console.log("MULTI-ENTRY CELLS:", JSON.stringify(multi3.slice(0, 5)));
// conflicting cells: show any cell whose kinds include both fill and dot
const conflicts = snap3.filter(s => s.kinds.includes("fill") && s.kinds.includes("dot"));
console.log("CONFLICT fill+dot cells:", JSON.stringify(conflicts.slice(0, 8)));
process.exit(0);
