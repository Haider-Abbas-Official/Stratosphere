const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const express = require("express");
const createTransfers = require("./transfers");

test("batch limits, resumable transfers, collisions and download ranges", async (t) => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), "strat-transfers-"));
    const uploads = path.join(temp, "uploads");
    await fs.mkdir(uploads);
    const app = express();
    app.use(createTransfers(uploads));
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(temp, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = (url, options) => fetch(base + url, options);
    const create = (files) => get("/transfers", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files })
    });
    const put = (url, offset, body) => get(url, {
        method: "PUT", headers: { "Upload-Offset": String(offset) }, body
    });
    const complete = (url) => get(url + "/complete", { method: "POST" });

    const limits = await (await get("/transfer-limits")).json();
    assert.equal(limits.maxBytes, 50_000_000_000);
    assert.equal(limits.maxFiles, 1000);
    assert.equal((await create([{ name: "oversized", size: limits.maxBytes + 1 }])).status, 413);
    assert.equal((await create([
        { name: "first", size: limits.maxBytes - 1 }, { name: "second", size: 2 }
    ])).status, 413);
    assert.equal((await create(Array.from({ length: 1001 }, () => ({ name: "empty", size: 0 })))).status, 400);
    assert.equal((await create(Array.from({ length: 1000 }, () => ({ name: "empty", size: 0 })))).status, 201);

    const bytes = Buffer.alloc(limits.chunkBytes, 33);
    const created = await create([{ name: "notes & files.txt", size: bytes.length + 3 },
        { name: "notes & files.txt", size: 0 }]);
    assert.equal(created.status, 201);
    const session = "/transfers/" + (await created.json()).id;
    const first = session + "/0";
    assert.equal((await complete(first)).status, 409);
    assert.equal((await put(first, 0, Buffer.alloc(limits.chunkBytes + 1))).status, 400);
    assert.equal((await put(first, 1, Buffer.from("bad offset"))).status, 409);
    assert.equal((await (await put(first, 0, bytes)).json()).offset, bytes.length);
    assert.equal((await (await put(first, 0, bytes)).json()).offset, bytes.length);
    assert.deepEqual((await (await get(session)).json()).files[0], { offset: bytes.length, complete: false });
    assert.deepEqual(await (await get("/files")).json(), []);
    assert.equal((await put(first, bytes.length, Buffer.from("end"))).status, 200);

    const finished = await (await complete(first)).json();
    assert.equal(finished.name, "notes & files.txt");
    assert.deepEqual(await (await complete(first)).json(), finished);
    const duplicate = await (await complete(session + "/1")).json();
    assert.equal(duplicate.name, "notes & files (2).txt");
    assert.equal(duplicate.size, 0);
    assert.deepEqual((await (await get(session)).json()).files[0], { offset: bytes.length + 3, complete: true });

    const listed = await (await get("/files")).json();
    assert.equal(listed.length, 2);
    assert.equal(listed.find(file => file.name === finished.name).size, bytes.length + 3);
    assert.ok(listed.every(file => Number.isFinite(Date.parse(file.uploadedAt))));
    const download = "/download/" + encodeURIComponent(finished.name);
    const partial = await get(download, { headers: { Range: `bytes=${bytes.length}-` } });
    assert.equal(partial.status, 206);
    assert.equal(await partial.text(), "end");
    const full = await get(download);
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), Buffer.concat([bytes, Buffer.from("end")]));
});
