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
				call: (method, params) => new Promise((res) => {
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
await ws.call("Page.enable", {});
await ws.call("Page.navigate", { url: "http://localhost:8642/p.html?lookair/10/10/3310000000331111000011134310000014541000101343111011011113311000002331001101122001331011120133100021" });
for (let i = 0; i < 60; i++) {
	await new Promise((r) => setTimeout(r, 500));
	const ready = await ws.eval('!!(window.ui && window.ui.puzzle && window.ui.puzzle.board && window.ui.puzzle.board.cell)');
	if (ready === true) break;
}
await new Promise((r) => setTimeout(r, 1000));
await ws.eval('(function(){ var b = document.getElementById("solver-run"); b.dispatchEvent(new MouseEvent("click")); return "clicked"; })()');
let status = "";
for (let i = 0; i < 120; i++) {
	await new Promise((r) => setTimeout(r, 500));
	status = await ws.eval('(document.getElementById("solver-status")||{textContent:""}).textContent');
	if (status && status !== "running solver from a blank answer..." && status !== "solver 待機中") break;
}
console.log("STATUS:", status);
const overlay = await ws.eval(`(function(){
	var bd = window.ui.puzzle.board, rows = [];
	for (var y = 0; y < 10; y++) {
		var row = "";
		for (var x = 0; x < 10; x++) {
			var c = bd.getc(x*2+1, y*2+1);
			var s = c._solverState;
			var kind = s && s.length ? (s[0].item && s[0].item.kind || s[0].item) : null;
			row += kind === "fill" ? "#" : kind === "dot" ? "+" : ".";
		}
		rows.push(row);
	}
	return rows.join("\\n");
})()`);
console.log("OVERLAY:"); console.log(overlay);
console.log("EXPECTED:");
console.log("##++++++++\n##++++++++\n+++###++++\n+++###++++\n+++###++++\n#++++++##+\n+++++++##+\n++++++#+++\n++##++++#+\n++##+++++#");
process.exit(0);
