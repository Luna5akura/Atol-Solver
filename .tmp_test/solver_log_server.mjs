import http from "http";
import fs from "fs";

const LOG = "/home/luna/Projects/VSCode/Webstorm/puzzle/.tmp_test/solver_overlap_events.log";

const server = http.createServer((req, res) => {
	res.setHeader("Access-Control-Allow-Origin", "*");
	res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
	res.setHeader("Access-Control-Allow-Headers", "Content-Type");
	if (req.method === "OPTIONS") {
		res.writeHead(204);
		res.end();
		return;
	}
	if (req.method === "POST" && req.url === "/solver-log") {
		let body = "";
		req.on("data", (c) => (body += c));
		req.on("end", () => {
			try {
				fs.appendFileSync(LOG, body + "\n");
			} catch (e) {
				console.error("log write failed:", e.message);
			}
			res.writeHead(200, { "Content-Type": "text/plain" });
			res.end("ok");
		});
		return;
	}
	if (req.method === "GET" && req.url === "/") {
		try {
			const txt = fs.readFileSync(LOG, "utf8");
			res.writeHead(200, { "Content-Type": "text/plain" });
			res.end(txt.split("\n").slice(-300).join("\n") + "\n");
		} catch (e) {
			res.writeHead(200, { "Content-Type": "text/plain" });
			res.end("(empty)\n");
		}
		return;
	}
	res.writeHead(404);
	res.end();
});
server.listen(8643, "127.0.0.1", () => {
	console.log("solver log server listening on 127.0.0.1:8643");
});
