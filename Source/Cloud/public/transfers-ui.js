"use strict";

const picker = document.getElementById("fileInput");
const uploadButton = document.getElementById("uploadBtn");
const fileList = document.getElementById("fileList");
const progress = document.getElementById("progressBar");
const transferStatus = document.getElementById("transferStatus");
const search = document.getElementById("fileSearch");
const group = document.getElementById("fileGroup");
const order = document.getElementById("fileOrder");
const selectShown = document.getElementById("selectShown");
const selectedCount = document.getElementById("selectedCount");
const downloadSelected = document.getElementById("downloadSelected");
const downloadStatus = document.getElementById("downloadStatus");
const queueName = "stratosphere:transfer";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
let library = [];
const selection = new Set();
let visibleNames = [];
let preparingDownload = false;

async function request(url, options) {
    const response = await fetch(url, options);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.error || `Request failed (${response.status}).`), { status: response.status });
    return result;
}

const limits = request("/transfer-limits").then(value => ({ value }), error => ({ error }));
const json = (data) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

function formatSize(bytes) {
    if (bytes < 1000) return `${bytes} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let size = bytes / 1000, unit = 0;
    while (size >= 1000 && unit < units.length - 1) { size /= 1000; unit++; }
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(size)} ${units[unit]}`;
}

function formatDuration(seconds) {
    const rounded = Math.max(1, Math.ceil(seconds));
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor(rounded % 3600 / 60);
    if (hours) return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
    const remainder = rounded % 60;
    if (minutes) return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`;
    return `${remainder} sec`;
}

function groupLabel(file) {
    if (group.value === "none") return "All files";
    if (group.value === "size") {
        if (file.size === 0) return "Empty files";
        if (file.size < 10_000_000) return "Under 10 MB";
        if (file.size < 1_000_000_000) return "10 MB to under 1 GB";
        return "1 GB and up";
    }
    return dateFormat.format(new Date(file.uploadedAt));
}

function renderLibrary() {
    const query = search.value.trim().toLocaleLowerCase();
    const files = library.filter(file => file.name.toLocaleLowerCase().includes(query));
    const comparators = {
        newest: (a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt),
        oldest: (a, b) => Date.parse(a.uploadedAt) - Date.parse(b.uploadedAt),
        biggest: (a, b) => b.size - a.size,
        smallest: (a, b) => a.size - b.size,
        name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })
    };
    files.sort(comparators[order.value]);
    visibleNames = files.map(file => file.name);
    document.getElementById("fileCount").textContent = `${files.length} of ${library.length} files`;
    const sections = new Map();
    for (const file of files) {
        const heading = groupLabel(file);
        if (!sections.has(heading)) sections.set(heading, []);
        sections.get(heading).push(file);
    }

    const output = document.createDocumentFragment();
    if (!files.length) {
        const empty = document.createElement("p");
        empty.className = "file-empty";
        empty.textContent = query ? "No files match your search." : "No files yet. Choose files above to share them.";
        output.append(empty);
    }
    for (const [heading, entries] of sections) {
        const section = document.createElement("section");
        section.className = "file-group";
        const title = document.createElement("h3");
        title.textContent = heading;
        const list = document.createElement("ul");
        section.append(title, list);
        for (const file of entries) {
            const row = document.createElement("li");
            const name = document.createElement("label");
            name.className = "shared-name";
            const check = document.createElement("input");
            check.type = "checkbox";
            check.checked = selection.has(file.name);
            check.dataset.file = file.name;
            const filename = document.createElement("span");
            filename.textContent = file.name;
            name.append(check, filename);
            const date = document.createElement("time");
            date.className = "date-tag";
            date.dateTime = file.uploadedAt;
            date.textContent = dateFormat.format(new Date(file.uploadedAt));
            const size = document.createElement("span");
            size.className = "shared-size";
            size.textContent = formatSize(file.size);
            const download = document.createElement("a");
            download.className = "download-action";
            download.href = `/download/${encodeURIComponent(file.name)}`;
            download.download = file.name;
            download.textContent = "Download";
            download.setAttribute("aria-label", "Download " + file.name);
            row.append(name, date, size, download);
            list.append(row);
        }
        output.append(section);
    }
    fileList.replaceChildren(output);
    updateSelection();
}

async function loadFiles() {
    library = await request("/files");
    const available = new Set(library.map(file => file.name));
    for (const name of selection) if (!available.has(name)) selection.delete(name);
    renderLibrary();
}

function updateSelection() {
    const count = visibleNames.filter(name => selection.has(name)).length;
    selectShown.checked = visibleNames.length > 0 && count === visibleNames.length;
    selectShown.indeterminate = count > 0 && count < visibleNames.length;
    selectShown.disabled = !visibleNames.length;
    selectedCount.textContent = `${selection.size} selected`;
    downloadSelected.disabled = !selection.size || preparingDownload;
}

async function downloadBatch() {
    const files = [...selection];
    preparingDownload = true;
    updateSelection();
    downloadStatus.textContent = "Preparing ZIP…";
    downloadStatus.classList.remove("transfer-error");
    try {
        const result = await request("/download-batch", json({ files }));
        const link = document.createElement("a");
        link.href = result.url;
        link.download = "Stratosphere-files.zip";
        document.body.append(link);
        link.click();
        link.remove();
        downloadStatus.textContent = "ZIP download requested.";
    } catch (error) {
        downloadStatus.textContent = error.message;
        downloadStatus.classList.add("transfer-error");
    } finally {
        preparingDownload = false;
        updateSelection();
    }
}

function setStatus(message, isError = false) {
    transferStatus.textContent = message;
    transferStatus.classList.toggle("transfer-error", isError);
}

function metadata(batch) {
    return JSON.stringify(batch.map(({ name, size, lastModified }) => [name, size, lastModified]));
}

function readResume() {
    try { return JSON.parse(localStorage.getItem(queueName)); }
    catch { return null; }
}

function saveResume(state) {
    try {
        if (state) localStorage.setItem(queueName, JSON.stringify(state));
        else localStorage.removeItem(queueName);
    } catch { /* A browser can block local storage. Uploads still work. */ }
}

async function createOrResume(files) {
    const key = metadata(files);
    const previous = readResume();
    if (previous?.key === key) {
        try {
            const status = await request(`/transfers/${previous.id}`);
            return { id: previous.id, files: status.files };
        } catch (error) {
            if (error.status !== 404) throw error;
        }
    }
    const { id } = await request("/transfers", json({ files: files.map(({ name, size }) => ({ name, size })) }));
    saveResume({ id, key });
    return { id, files: files.map(() => ({ offset: 0, complete: false })) };
}

function putChunk(url, offset, blob, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", url);
        xhr.responseType = "json";
        xhr.setRequestHeader("Upload-Offset", String(offset));
        xhr.upload.addEventListener("progress", event => onProgress(Math.min(event.loaded, blob.size)));
        xhr.addEventListener("load", () => {
            if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response || {});
            reject(Object.assign(new Error(xhr.response?.error || `Request failed (${xhr.status}).`), { status: xhr.status }));
        });
        const disconnected = () => reject(new Error("The upload connection was interrupted."));
        xhr.addEventListener("error", disconnected);
        xhr.addEventListener("abort", disconnected);
        xhr.addEventListener("timeout", disconnected);
        xhr.send(blob);
    });
}

async function sendChunk(url, offset, blob, onProgress) {
    for (let attempt = 0; ; attempt++) {
        try {
            return await putChunk(url, offset, blob, onProgress);
        } catch (error) {
            onProgress(0);
            if (attempt >= 3 || (error.status && error.status !== 409 && error.status < 500) || error.status === 507) throw error;
            await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
        }
    }
}

async function uploadSelection() {
    const files = Array.from(picker.files);
    if (!files.length) { setStatus("Choose at least one file.", true); return; }
    const total = files.reduce((sum, file) => sum + file.size, 0);
    uploadButton.disabled = true;
    picker.disabled = true;
    progress.value = 0;
    setStatus("Preparing upload…");
    try {
        const { value: policy, error } = await limits;
        if (error) throw error;
        if (files.length > policy.maxFiles || total > policy.maxBytes) {
            throw new Error("Choose up to 1,000 files with a combined size of 50 GB or less.");
        }
        const upload = await createOrResume(files);
        const complete = upload.files.map(file => file.complete);
        let transferred = upload.files.reduce((sum, file) => sum + file.offset, 0);
        let finished = complete.filter(Boolean).length;
        const started = performance.now();
        const initialBytes = transferred;
        const inFlight = new Map();
        let lastReport = -Infinity;
        const report = (force = false) => {
            const now = performance.now();
            if (!force && now - lastReport < 500) return;
            lastReport = now;
            const sent = transferred + [...inFlight.values()].reduce((sum, bytes) => sum + bytes, 0);
            const elapsed = Math.max(.5, (now - started) / 1000);
            const rate = (sent - initialBytes) / elapsed;
            const remaining = total - sent;
            const eta = remaining <= 0 ? "Finishing upload…" :
                rate > 0 ? `About ${formatDuration(remaining / rate)} left` : "Estimating time left…";
            progress.value = Math.min(99, total ? 100 * sent / total : 100 * finished / files.length);
            setStatus(`${finished}/${files.length} files · ${formatSize(sent)} of ${formatSize(total)}${rate > 0 ? " · " + formatSize(rate) + "/s" : ""} · ${eta}`);
        };
        let next = 0, failure;
        const worker = async () => {
            while (!failure && next < files.length) {
                const index = next++;
                if (complete[index]) continue;
                const file = files[index];
                const url = `/transfers/${upload.id}/${index}`;
                let offset = upload.files[index].offset;
                try {
                    while (!failure && offset < file.size) {
                        const chunk = file.slice(offset, offset + policy.chunkBytes);
                        const result = await sendChunk(url, offset, chunk, loaded => {
                            inFlight.set(index, loaded);
                            report();
                        });
                        inFlight.delete(index);
                        if (!Number.isSafeInteger(result.offset) || result.offset <= offset || result.offset > file.size) {
                            throw new Error("The server returned an invalid upload offset.");
                        }
                        transferred += result.offset - offset;
                        offset = result.offset;
                        report();
                    }
                    if (!failure) {
                        await request(url + "/complete", { method: "POST" });
                        finished++;
                        report(true);
                    }
                } catch (error) { failure ??= error; }
            }
        };
        report(true);
        const updates = setInterval(report, 1000);
        try {
            await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));
        } finally {
            clearInterval(updates);
        }
        if (failure) throw failure;
        saveResume(null);
        picker.value = "";
        document.getElementById("fileName").textContent = "No files selected";
        progress.value = 100;
        setStatus(`Uploaded ${files.length} ${files.length === 1 ? "file" : "files"}.`);
        try { await loadFiles(); }
        catch { setStatus("Upload finished. Refresh the page to update the file list."); }
    } catch (error) {
        if (error.status === 404) saveResume(null);
        setStatus(`${error.message} You can retry with the same selection.`, true);
    } finally {
        uploadButton.disabled = false;
        picker.disabled = false;
    }
}

search.addEventListener("input", renderLibrary);
group.addEventListener("change", renderLibrary);
order.addEventListener("change", renderLibrary);
fileList.addEventListener("change", event => {
    const { checked, dataset } = event.target;
    if (!dataset.file) return;
    if (checked) selection.add(dataset.file);
    else selection.delete(dataset.file);
    updateSelection();
});
selectShown.addEventListener("change", () => {
    for (const checkbox of fileList.querySelectorAll("input[data-file]")) {
        checkbox.checked = selectShown.checked;
        if (checkbox.checked) selection.add(checkbox.dataset.file);
        else selection.delete(checkbox.dataset.file);
    }
    updateSelection();
});
downloadSelected.addEventListener("click", downloadBatch);
uploadButton.addEventListener("click", uploadSelection);
loadFiles().catch(() => { fileList.textContent = "The file list is unavailable. Refresh to try again."; });
