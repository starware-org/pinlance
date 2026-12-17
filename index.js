const http = require("http");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

require("dotenv").config();

const ROOT = path.join(__dirname, "www");
const PORT = Number(process.env.PORT || 8080);
const TEST_USERS_ENABLED = process.env.TEST_USERS_ENABLED === "true";
const MAX_BODY_SIZE = 16 * 1024;
const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "pinlance",
  waitForConnections: true,
  connectionLimit: 10,
  charset: "utf8mb4",
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function isLoopback(address) {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_SIZE) {
        reject(Object.assign(new Error("Request body is too large"), { statusCode: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_BODY_SIZE) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function handleUsersApi(req, res, pathname) {
  if (!TEST_USERS_ENABLED || process.env.NODE_ENV === "production") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (!isLoopback(req.socket.remoteAddress)) {
    sendJson(res, 403, { error: "This test API is only available locally" });
    return;
  }

  if (pathname === "/api/users" && req.method === "GET") {
    const [users] = await pool.query(
      "SELECT id, name, email, created_at FROM users ORDER BY id DESC"
    );
    sendJson(res, 200, users);
    return;
  }

  if (pathname === "/api/users" && req.method === "POST") {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("application/json")) {
      sendJson(res, 415, { error: "Content-Type must be application/json" });
      return;
    }

    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      sendJson(res, 400, { error: "Request body must be a JSON object" });
      return;
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    if (name.length < 1 || name.length > 100) {
      sendJson(res, 400, { error: "Name must contain between 1 and 100 characters" });
      return;
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(res, 400, { error: "Enter a valid email address" });
      return;
    }

    try {
      const [result] = await pool.execute(
        "INSERT INTO users (name, email) VALUES (?, ?)",
        [name, email]
      );
      sendJson(res, 201, { id: result.insertId, name, email });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        sendJson(res, 409, { error: "A user with this email already exists" });
        return;
      }
      throw error;
    }
    return;
  }

  const deleteMatch = pathname.match(/^\/api\/users\/([1-9]\d*)$/);
  if (deleteMatch && req.method === "DELETE") {
    const userId = Number(deleteMatch[1]);
    if (!Number.isSafeInteger(userId) || userId > 4294967295) {
      sendJson(res, 400, { error: "Invalid user ID" });
      return;
    }
    const [result] = await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    if (result.affectedRows === 0) {
      sendJson(res, 404, { error: "User not found" });
      return;
    }
    res.writeHead(204).end();
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

async function serveStatic(res, pathname) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(pathname);
  } catch (error) {
    res.writeHead(400).end("Bad Request");
    return;
  }

  if (urlPath === "/admin/users") urlPath = "/admin/users.html";
  let filePath = path.resolve(ROOT, "." + urlPath);
  const relativePath = path.relative(ROOT, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (!statError && stats.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }

    fs.readFile(filePath, (readError, data) => {
      if (readError) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
      });
      res.end(data);
    });
  });
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname.startsWith("/api/")) {
      await handleUsersApi(req, res, pathname);
      return;
    }
    await serveStatic(res, pathname);
  } catch (error) {
    console.error("Request failed:", error);
    if (!res.headersSent) {
      const statusCode = error.statusCode || 503;
      sendJson(res, statusCode, {
        error: statusCode === 503 ? "Database request failed" : error.message,
      });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, () => {
  console.log(`Aqui o website: http://localhost:${PORT}`);
  pool.query("SELECT 1")
    .then(() => console.log("Ligação à base de dados MySQL estabelecida."))
    .catch((error) => console.error("Falha na ligação à base de dados MySQL:", error.message));
});
