// Keeps the game's hand mesh in the browser, so the game's archive is opened once. A browser that refuses (a private
// window) only means opening it again.

function open() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("vreload-magazine-aligner", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("files");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function run(how, work) {
    try {
        const db = await open();
        return await new Promise((resolve, reject) => {
            const request = work(db.transaction("files", how).objectStore("files"));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.warn("No browser storage:", error);
        return null;
    }
}

export const store = (key, value) => run("readwrite", (files) => files.put(value, key));
export const recall = (key) => run("readonly", (files) => files.get(key));
