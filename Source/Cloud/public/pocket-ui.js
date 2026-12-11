(() => {
    "use strict";

    const editor = document.getElementById("editor");
    const save = document.getElementById("saveBtn2");
    const attach = document.getElementById("pocketImages");
    const pasteImage = document.getElementById("pastePocketImage");
    const maxImageBytes = 10 * 1024 * 1024;
    const imageTypes = ["png", "jpeg", "webp", "gif", "avif", "bmp"];
    const imageData = /^data:image\/(?:png|jpeg|webp|gif|avif|bmp);base64,[a-z0-9+/]+={0,2}$/i;
    const formatting = new Set(["A", "B", "BLOCKQUOTE", "BR", "CODE", "DIV", "EM", "H1", "H2",
        "H3", "H4", "H5", "H6", "HR", "I", "LI", "OL", "P", "PRE", "S", "SPAN", "STRONG",
        "SUB", "SUP", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL"]);
    let selectionRange;
    let pendingImages = 0;
    let saving = false;

    function status(message, success) {
        displayStatus("pocketSaved", message, success);
    }

    function safeContent(html) {
        const template = document.createElement("template");
        template.innerHTML = html;
        const result = document.createDocumentFragment();

        function appendClean(target, node) {
            if (node.nodeType === Node.TEXT_NODE) {
                target.append(document.createTextNode(node.data));
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
            const tag = node.tagName;
            if (tag === "IMG") {
                const source = node.getAttribute("src") || "";
                if (imageData.test(source) || /^https?:\/\//i.test(source)) {
                    const image = document.createElement("img");
                    image.referrerPolicy = "no-referrer";
                    image.src = source;
                    image.alt = node.alt || "Pocket image";
                    target.append(image);
                }
                return;
            }

            if (["SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "OBJECT", "EMBED"].includes(tag)) return;
            if (formatting.has(tag)) {
                const element = document.createElement(tag.toLowerCase());
                for (const property of ["color", "backgroundColor", "fontWeight", "fontStyle", "textDecorationLine", "textAlign"]) {
                    element.style[property] = node.style[property];
                }
                const href = node.getAttribute("href") || "";
                if (tag === "A" && /^(https?:\/\/|mailto:)/i.test(href)) {
                    element.href = href;
                    element.target = "_blank";
                    element.rel = "noopener noreferrer";
                }
                target.append(element);
                target = element;
            }
            for (const child of node.childNodes) appendClean(target, child);
        }

        for (const node of template.content.childNodes) appendClean(result, node);
        return result;
    }

    function insert(content) {
        const selection = window.getSelection();
        const current = selection.rangeCount ? selection.getRangeAt(0) : null;
        const range = current && editor.contains(current.commonAncestorContainer)
            ? current
            : selectionRange || document.createRange();

        if (!editor.contains(range.commonAncestorContainer)) {
            range.selectNodeContents(editor);
            range.collapse(false);
        }
        const last = content.lastChild || content;
        range.deleteContents();
        range.insertNode(content);
        range.setStartAfter(last);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        selectionRange = range.cloneRange();
    }

    function clipboardImages(data) {
        const items = Array.from(data.items || []).filter(item => item.kind === "file" && item.type.startsWith("image/"));
        const images = items.map(item => item.getAsFile()).filter(Boolean);
        return images.length ? images : Array.from(data.files || []).filter(file => file.type.startsWith("image/"));
    }

    function readImage(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => imageData.test(reader.result) ? resolve(reader.result) : reject(new Error());
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    async function addImages(files) {
        const accepted = files.filter(file => imageTypes.some(type => file.type === "image/" + type)
            && file.size > 0 && file.size <= maxImageBytes);
        if (!accepted.length) {
            status("Use PNG, JPEG, WebP, GIF, AVIF or BMP images up to 10 MB each.", false);
            return;
        }
        const fragment = document.createDocumentFragment();
        const placeholders = accepted.map(() => {
            const span = document.createElement("span");
            span.textContent = "Adding image…";
            fragment.append(span, document.createElement("br"));
            return span;
        });
        insert(fragment);
        editor.focus();

        pendingImages += 1;
        save.disabled = true;
        const results = await Promise.allSettled(accepted.map(readImage));
        results.forEach((result, index) => {
            if (result.status !== "fulfilled") {
                placeholders[index].remove();
                return;
            }
            const image = document.createElement("img");
            image.src = result.value;
            image.alt = accepted[index].name || "Pasted image";
            placeholders[index].replaceWith(image);
        });
        pendingImages -= 1;
        save.disabled = pendingImages > 0 || saving;
        const allAdded = results.every(result => result.status === "fulfilled") && accepted.length === files.length;
        status(allAdded
            ? "Image added. Save Pocket to share it."
            : "Some images could not be added. Use supported images up to 10 MB.", allAdded);
    }

    document.addEventListener("selectionchange", () => {
        const selection = window.getSelection();
        if (selection.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
            selectionRange = selection.getRangeAt(0).cloneRange();
        }
    });

    editor.addEventListener("paste", event => {
        const data = event.clipboardData;
        if (!data) return;
        event.preventDefault();
        const images = clipboardImages(data);
        if (images.length) {
            void addImages(images);
            return;
        }
        const rich = safeContent(data.getData("text/html"));
        const text = data.getData("text/plain");
        if (rich.hasChildNodes()) insert(rich);
        else if (text) {
            const lines = document.createDocumentFragment();
            text.split(/\r\n?|\n/).forEach((line, index) => {
                if (index) lines.append(document.createElement("br"));
                lines.append(document.createTextNode(line));
            });
            insert(lines);
        } else status("No image was shared by the clipboard. Try Add image.", false);
    });

    attach.addEventListener("change", () => {
        const files = [...attach.files];
        attach.value = "";
        if (files.length) void addImages(files);
    });

    pasteImage.addEventListener("click", async () => {
        try {
            const items = await navigator.clipboard.read();
            const files = await Promise.all(items.flatMap(item => {
                const type = imageTypes.map(value => "image/" + value).find(value => item.types.includes(value));
                return type ? [item.getType(type)] : [];
            }));
            if (files.length) await addImages(files);
            else status("No supported image was found in the clipboard. Try Add image.", false);
        } catch {
            status("Clipboard access was unavailable. Long-press to paste or use Add image.", false);
        }
    });

    save.addEventListener("click", async () => {
        saving = true;
        save.disabled = true;
        try {
            const response = await fetch("/pocket", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ html: editor.innerHTML }),
            });
            if (response.status === 413) {
                status("Pocket is too large. Remove an image and try again.", false);
            } else if (!response.ok) {
                status("Could not save Pocket. Try again.", false);
            } else {
                status("Pocket saved.", true);
            }
        } catch {
            status("Could not save Pocket. Check the connection and try again.", false);
        } finally {
            saving = false;
            save.disabled = pendingImages > 0;
        }
    });

    fetch("/pocket")
        .then(response => {
            if (!response.ok) throw new Error();
            return response.text();
        })
        .then(html => {
            editor.replaceChildren(safeContent(html));
            editor.contentEditable = "true";
            save.disabled = false;
            attach.disabled = false;
            pasteImage.hidden = !navigator.clipboard?.read;
        })
        .catch(() => status("Could not load Pocket. Reload the page to try again.", false));
})();
