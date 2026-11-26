const http = require("http");
const fs = require("fs");
http.get("http://127.0.0.1:7860/api/kb/ask?q=" + encodeURIComponent("????????") + "&limit=2", (r) => {
  let b = ""; r.setEncoding("utf8");
  r.on("data", (c) => b += c);
  r.on("end", () => { fs.writeFileSync(__dirname + "/../tools/api_out.txt", r.statusCode + "\n" + b, "utf8"); console.log("ok"); });
});
