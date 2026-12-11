const express = require("express");
const createTransfers = require("./transfers");
const path = require("path");
const fs = require("fs");


const app = express();
const PORT = 3000;

// All storage paths are anchored to this script, not the process working directory.
const uploadFolder = path.join(__dirname, "uploads");
const textFilePath = path.join(__dirname, "Text.txt");
const pocketFilePath = path.join(__dirname, "Pocket.html");
const portFilePath = path.join(__dirname, "PORT.txt");

fs.mkdirSync(uploadFolder, { recursive: true });
app.use(express.static(path.join(__dirname, "public")));
app.use(createTransfers(uploadFolder));
app.use(express.json({ limit: "50mb" }));
// Reading Text File
app.get('/text', (req, res) => {
    fs.readFile(textFilePath, 'utf8', (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') return res.send(''); 
            return res.status(500).send('Error reading text file storage');
        }
        res.send(data);
    });
});

// Writing Text File Asynchronously
app.post("/text", (req, res) => {
    const newText = req.body.text || "";
    fs.writeFile(textFilePath, newText, 'utf8', err => {
        if (err) return res.sendStatus(500);
        return res.sendStatus(200);
    });
});

// Save HTML file (POCKET) - Non-Blocking Async
app.post("/pocket", (req, res) => {
    const htmlContent = req.body.html || "";
    fs.writeFile(pocketFilePath, htmlContent, "utf8", (err) => {
        if (err) return res.status(500).send("Error compiling pocket changes");
        res.send("Saved");
    });
});

// Load HTML (POCKET)
app.get("/pocket", (req, res) => {
    res.type("text/plain");
    fs.readFile(pocketFilePath, "utf8", (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') return res.send(''); 
            return res.status(500).send("Error reading pocket storage");
        }
        res.send(data);
    });
});

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Request is too large" });
    console.error("Unhandled route error:", err);
    res.status(500).json({ error: "Internal server error" });
});

// Dynamic Port Binding Loop Engine
function tryToConnect(targetPort, attempts = 0) {
    if (attempts >= 20) {
        console.error("Could not find an open port after 20 attempts.");
        process.exit(1);
    }

    const server = app.listen(targetPort, "0.0.0.0", () => {
        fs.writeFile(portFilePath, String(targetPort), (err) => {
            if (err) console.error("Could not log port to file text metadata");
            console.log(`🚀 Stratosphere Engine active on: http://localhost:${targetPort}`);
        });
    });

    // Slow or interrupted Wi-Fi uploads must not be cut off by Node's short defaults.
    server.timeout = 30 * 60 * 1000;
    server.keepAliveTimeout = 30 * 60 * 1000;
    server.headersTimeout = 30 * 60 * 1000 + 1000;

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`⚠️ Port ${targetPort} in use, attempting allocation shift upward...`);
            tryToConnect(targetPort + 1, attempts + 1);
            return;
        }

        console.error(`Failed to start Stratosphere server on port ${targetPort}:`, err);
        process.exit(1);
    });
}

tryToConnect(PORT);
