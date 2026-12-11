const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const archiver = require("archiver");
const { randomUUID } = require("node:crypto");
const { pipeline } = require("node:stream/promises");

const maxBytes = 50_000_000_000;
const maxFiles = 1000;
const chunkBytes = 16 * 1024 * 1024;
const expiryMs = 24 * 60 * 60 * 1000;
const downloadExpiryMs = 2 * 60 * 1000;
const maxDownloadTickets = 128;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const pendingUpload = /^\d{13}-[0-9a-f]{8}-.*\.uploading$/;

function error(status, message) {
    return Object.assign(new Error(message), { status });
}

function storedName(input) {
    if (typeof input !== "string" || input.length > 255) throw error(400, "Invalid file name.");
    let name = input.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[ .]+$/, "");
    if (!name || name === "." || name === "..") throw error(400, "Invalid file name.");
    if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) || name.startsWith(".")) {
        name = "_" + name;
    }
    return name.slice(0, 255);
}

async function fileStat(location) {
    try { return await fs.lstat(location); }
    catch (err) { if (err.code !== "ENOENT") throw err; }
}

async function mapBounded(items, mapper, limit = 32) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await mapper(items[index], index);
        }
    }));
    return results;
}

function createTransfers(uploadFolder) {
    const router = express.Router();
    const temporary = path.join(path.dirname(uploadFolder), ".transfers");
    const active = new Set();
    const sessions = new Map();
    const opening = new Map();
    const downloadTickets = new Map();
    const ready = fs.mkdir(temporary, { recursive: true });
    let publishQueue = Promise.resolve();
    let cleaning = false;

    const route = (handler) => (req, res, next) =>
        Promise.resolve().then(() => handler(req, res, next)).catch(next);

    function downloadPath(name) {
        if (typeof name !== "string" || !name || name.length > 255 || name === "." || name === ".." ||
            /[/\\:\x00-\x1f]/.test(name) || pendingUpload.test(name)) {
            throw error(404, "File not found.");
        }
        return path.join(uploadFolder, name);
    }

    async function downloadEntry(name) {
        const file = downloadPath(name);
        const stats = await fileStat(file);
        if (!stats?.isFile()) throw error(404, "A selected file is no longer available. Refresh and try again.");
        return { name, file, stats };
    }

    function withLock(key, action) {
        if (active.has(key)) throw error(409, "This file already has a request in progress. Retry shortly.");
        active.add(key);
        return Promise.resolve().then(action).finally(() => active.delete(key));
    }

    async function getSession(id) {
        if (!uuidPattern.test(id)) throw error(404, "Transfer expired. Start a new upload.");
        if (sessions.has(id)) return sessions.get(id);
        if (opening.has(id)) return opening.get(id);
        const load = (async () => {
            const directory = path.join(temporary, id);
            try {
                const manifest = JSON.parse(await fs.readFile(path.join(directory, "manifest.json"), "utf8"));
                const session = { directory, files: manifest.files, outcomes: new Map() };
                sessions.set(id, session);
                return session;
            } catch (err) {
                if (err.code === "ENOENT") throw error(404, "Transfer expired. Start a new upload.");
                throw err;
            }
        })();
        opening.set(id, load);
        try { return await load; }
        finally { opening.delete(id); }
    }

    function getFile(session, indexValue) {
        if (!/^\d+$/.test(indexValue)) throw error(404, "File is not part of this transfer.");
        const index = Number(indexValue);
        const file = session.files[index];
        if (!file) throw error(404, "File is not part of this transfer.");
        return { ...file, index, partial: path.join(session.directory, `${index}.part`) };
    }

    function touch(session) {
        const now = new Date();
        return fs.utimes(session.directory, now, now);
    }

    async function getOutcome(session, file) {
        if (!session.outcomes.has(file.index)) {
            let outcome = null;
            try {
                outcome = JSON.parse(await fs.readFile(path.join(session.directory, `${file.index}.done.json`), "utf8"));
            } catch (err) {
                if (err.code !== "ENOENT") throw err;
            }
            session.outcomes.set(file.index, outcome);
        }
        return session.outcomes.get(file.index);
    }

    async function removeExpired() {
        if (cleaning) return;
        cleaning = true;
        try {
            await ready;
            const entries = await fs.readdir(temporary, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isDirectory() || !uuidPattern.test(entry.name)) continue;
                const prefix = entry.name + "/";
                if ([...active].some((key) => key.startsWith(prefix))) continue;
                const directory = path.join(temporary, entry.name);
                const stat = await fileStat(directory);
                if (!stat || Date.now() - stat.mtimeMs < expiryMs) continue;
                if ([...active].some((key) => key.startsWith(prefix))) continue;
                await withLock(prefix + "cleanup", async () => {
                    sessions.delete(entry.name);
                    await fs.rm(directory, { recursive: true, force: true });
                });
            }
        } finally { cleaning = false; }
    }

    const runCleanup = () => removeExpired().catch((err) => console.error("Transfer cleanup:", err.message));
    runCleanup();
    setInterval(runCleanup, 30 * 60 * 1000).unref();

    router.get("/transfer-limits", (req, res) => res.json({ maxBytes, maxFiles, chunkBytes }));

    router.post("/transfers", express.json({ limit: "2mb" }), route(async (req, res) => {
        const files = req.body?.files;
        if (!Array.isArray(files) || !files.length || files.length > maxFiles) {
            throw error(400, "Choose between 1 and 1,000 files per upload.");
        }
        let total = 0;
        const manifest = files.map((file) => {
            if (!file || !Number.isSafeInteger(file.size) || file.size < 0) {
                throw error(400, "Invalid file size.");
            }
            total += file.size;
            if (total > maxBytes) throw error(413, "The upload batch exceeds 50 GB.");
            return { name: storedName(file.name), size: file.size };
        });
        await ready;
        const disk = await fs.statfs(temporary);
        if (total > disk.bavail * disk.bsize) throw error(507, "The server does not have enough disk space.");
        const id = randomUUID();
        const directory = path.join(temporary, id);
        await fs.mkdir(directory);
        try {
            await fs.writeFile(path.join(directory, "manifest.json"), JSON.stringify({ files: manifest }));
        } catch (err) {
            await fs.rm(directory, { recursive: true, force: true });
            throw err;
        }
        sessions.set(id, { directory, files: manifest, outcomes: new Map() });
        res.status(201).json({ id });
    }));

    router.get("/transfers/:id", route(async (req, res) => withLock(req.params.id + "/status", async () => {
        if (active.has(req.params.id + "/cleanup")) throw error(404, "Transfer expired. Start a new upload.");
        const session = await getSession(req.params.id);
        await touch(session);
        const files = await mapBounded(session.files, async (_, index) => {
            const file = getFile(session, String(index));
            const outcome = await getOutcome(session, file);
            const stat = outcome ? null : await fileStat(file.partial);
            return { offset: outcome ? file.size : (stat?.size ?? 0), complete: Boolean(outcome) };
        });
        res.json({ files });
    })));

    router.put("/transfers/:id/:index", route(async (req, res) => {
        const { id, index } = req.params;
        if (!/^(0|[1-9]\d*)$/.test(index)) throw error(404, "File is not part of this transfer.");
        return withLock(id + "/" + index, async () => {
            if (active.has(id + "/cleanup")) throw error(404, "Transfer expired. Start a new upload.");
            const session = await getSession(id);
            const file = getFile(session, index);
            await touch(session);
            const offsetHeader = req.get("Upload-Offset") || "";
            const lengthHeader = req.get("Content-Length") || "";
            const offset = Number(offsetHeader), length = Number(lengthHeader);
            if (!/^\d+$/.test(offsetHeader) || !/^\d+$/.test(lengthHeader) ||
                !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
                length < 1 || length > chunkBytes || offset + length > file.size) {
                throw error(400, "Invalid file range.");
            }
            const done = await getOutcome(session, file);
            const current = done ? file.size : ((await fileStat(file.partial))?.size ?? 0);
            if (offset < current && offset + length <= current) {
                req.resume();
                return res.json({ offset: current });
            }
            if (offset !== current || done) throw error(409, "Upload offset changed. Retry to resume.");
            const handle = await fs.open(file.partial, current ? "r+" : "w");
            let written = 0;
            try {
                for await (const chunk of req) {
                    if (written + chunk.length > length) throw error(400, "Upload exceeded the declared range.");
                    let processed = 0;
                    while (processed < chunk.length) {
                        const result = await handle.write(chunk, processed, chunk.length - processed, offset + written + processed);
                        if (!result.bytesWritten) throw error(500, "The server could not write upload data.");
                        processed += result.bytesWritten;
                    }
                    written += chunk.length;
                }
                if (written !== length) throw error(400, "Upload ended before the declared range.");
            } catch (err) {
                await handle.truncate(offset).catch(() => {});
                throw err;
            } finally { await handle.close(); }
            res.json({ offset: offset + written });
        });
    }));

    async function publishFile(session, file) {
        let outcome = await getOutcome(session, file);
        if (outcome) return outcome;
        const receipt = path.join(session.directory, `${file.index}.done.json`);
        const pending = receipt + ".pending";
        if (await fileStat(pending)) {
            const previous = JSON.parse(await fs.readFile(pending, "utf8"));
            const source = await fileStat(file.partial);
            const destination = await fileStat(path.join(uploadFolder, previous.name));
            if (destination?.isFile() && destination.size === file.size &&
                (!source || (source.dev === destination.dev && source.ino === destination.ino))) {
                await fs.rename(pending, receipt);
                session.outcomes.set(file.index, previous);
                await fs.rm(file.partial, { force: true }).catch((err) => console.error("Transfer cleanup:", err.message));
                return previous;
            }
        }
        const part = await fileStat(file.partial);
        if ((part?.size ?? 0) !== file.size) throw error(409, "The upload is incomplete.");
        if (!part) await fs.writeFile(file.partial, Buffer.alloc(0), { flag: "wx" });
        const extension = path.extname(file.name);
        const stem = file.name.slice(0, file.name.length - extension.length);
        let name = file.name;
        let suffix = 1;
        while (await fileStat(path.join(uploadFolder, name))) {
            const addition = ` (${++suffix})`;
            const ext = extension.slice(0, 255 - addition.length);
            name = stem.slice(0, 255 - addition.length - ext.length) + addition + ext;
        }
        const target = path.join(uploadFolder, name);
        const now = new Date();
        outcome = { name, size: file.size, uploadedAt: now.toISOString() };
        await fs.writeFile(pending + ".tmp", JSON.stringify(outcome));
        await fs.rename(pending + ".tmp", pending);
        await fs.utimes(file.partial, now, now);
        try {
            await fs.link(file.partial, target);
        } catch (err) {
            if (!["ENOTSUP", "EPERM", "EXDEV", "EOPNOTSUPP"].includes(err.code)) throw err;
            // Some Windows volumes do not support hard links. Within the
            // serial publish queue a same-volume rename still avoids copying.
            await fs.rename(file.partial, target);
        }
        await fs.rename(pending, receipt);
        session.outcomes.set(file.index, outcome);
        await fs.rm(file.partial, { force: true }).catch((err) => console.error("Transfer cleanup:", err.message));
        return outcome;
    }

    router.post("/transfers/:id/:index/complete", route(async (req, res) => {
        const { id, index } = req.params;
        if (!/^(0|[1-9]\d*)$/.test(index)) throw error(404, "File is not part of this transfer.");
        return withLock(id + "/" + index, async () => {
            if (active.has(id + "/cleanup")) throw error(404, "Transfer expired. Start a new upload.");
            const session = await getSession(id);
            const file = getFile(session, index);
            await touch(session);
            const publication = publishQueue.then(() => publishFile(session, file));
            publishQueue = publication.catch(() => {});
            res.json(await publication);
        });
    }));

    router.get("/files", route(async (req, res) => {
        const entries = await fs.readdir(uploadFolder, { withFileTypes: true });
        const list = entries.filter((entry) => entry.isFile() && !pendingUpload.test(entry.name));
        const files = await mapBounded(list, async ({ name }) => {
            const stat = await fileStat(path.join(uploadFolder, name));
            if (!stat?.isFile()) return null;
            const legacyTimestamp = /^(\d{13})-[0-9a-f]{8}-/.exec(name);
            const timestamp = legacyTimestamp ? Number(legacyTimestamp[1]) : stat.birthtimeMs || stat.mtimeMs;
            return { name, size: stat.size, uploadedAt: new Date(timestamp).toISOString() };
        });
        res.json(files.filter(Boolean));
    }));

    router.get("/download/:name", route(async (req, res, next) => {
        const { name, file } = await downloadEntry(req.params.name);
        res.download(file, name, { dotfiles: "allow" }, (err) => { if (err) next(err); });
    }));

    router.post("/download-batch", express.json({ limit: "2mb" }), route(async (req, res) => {
        const { files } = req.body || {};
        if (!Array.isArray(files) || !files.length || files.length > maxFiles) {
            throw error(400, "Select between 1 and 1,000 files.");
        }
        const names = [...new Set(files)];
        await mapBounded(names, downloadEntry);
        const now = Date.now();
        for (const [id, ticket] of downloadTickets) {
            if (ticket.expires <= now) downloadTickets.delete(id);
        }
        if (downloadTickets.size >= maxDownloadTickets) {
            throw error(503, "Too many downloads are being prepared. Try again shortly.");
        }
        const id = randomUUID();
        downloadTickets.set(id, { names, expires: now + downloadExpiryMs });
        res.set("Cache-Control", "no-store").json({ url: `/download-batch/${id}` });
    }));

    router.head("/download-batch/:id", (req, res) => {
        const ticket = downloadTickets.get(req.params.id);
        if (!ticket || ticket.expires <= Date.now()) return res.sendStatus(404);
        res.set("Cache-Control", "no-store").attachment("Stratosphere-files.zip").end();
    });

    router.get("/download-batch/:id", route(async (req, res) => {
        const ticket = downloadTickets.get(req.params.id);
        downloadTickets.delete(req.params.id);
        if (!ticket || ticket.expires <= Date.now()) throw error(404, "Download expired. Select the files again.");
        const entries = await mapBounded(ticket.names, downloadEntry);
        const archive = archiver("zip", { store: true });
        archive.on("warning", err => archive.destroy(err));
        const abort = () => { if (!res.writableFinished) archive.abort(); };
        res.once("close", abort);
        res.set("Cache-Control", "no-store").attachment("Stratosphere-files.zip");
        const streaming = pipeline(archive, res);
        try {
            for (const { file, name, stats } of entries) archive.file(file, { name, stats });
            await Promise.all([archive.finalize(), streaming]);
        } finally {
            res.off("close", abort);
        }
    }));

    router.use((err, req, res, next) => {
        if (res.headersSent || res.destroyed) return next(err);
        const status = err.code === "ENOSPC" ? 507 : (err.status || 500);
        if (status >= 500) console.error(err.message);
        res.status(status).json({ error: status === 507 ? "The server ran out of disk space." :
            status >= 500 && status !== 503 ? "The server could not complete the transfer." : err.message });
    });

    return router;
}

module.exports = createTransfers;
