/* Speech cleanup uses RNNoise v0.2. License: /assets/lectures/rnnoise-license.txt */
export function connectSpeechCleanup(audio, toggle, status) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    let context;
    let source;
    let worklet;
    let connecting;
    let destination;
    let failed = false;

    function route() {
        const filtered = !failed && toggle.checked && worklet && context.state === "running";
        if (filtered && !source) source = context.createMediaElementSource(audio);
        const next = filtered ? worklet : context?.destination;
        if (source && next !== destination) {
            source.disconnect();
            source.connect(next);
            destination = next;
            if (filtered) worklet.port.postMessage("reset");
        }
        status.textContent = failed ? "Speech cleanup is unavailable in this browser. Playing original audio."
            : !toggle.checked ? ""
            : filtered ? "Reducing background noise"
            : "Loading speech cleanup…";
    }

    function unavailable(error) {
        if (error && !failed) console.warn("Lecture Flow speech cleanup could not start.", error);
        failed = true;
        toggle.disabled = true;
        toggle.checked = false;
        route();
    }

    async function prepare() {
        const [module] = await Promise.all([
            fetch("/assets/lectures/rnnoise-v1.wasm").then(response => {
                if (!response.ok) throw new Error("Could not load speech cleanup.");
                return WebAssembly.compileStreaming(response);
            }),
            context.audioWorklet.addModule("/assets/lectures/worklet-v1.js"),
        ]);

        const node = new AudioWorkletNode(context, "lecture-flow-cleanup", {
            channelCount: 2,
            channelCountMode: "clamped-max",
            outputChannelCount: [2],
            processorOptions: { module },
        });
        const ready = new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("Speech cleanup could not start.")), 8000);
            node.port.onmessage = event => {
                if (event.data !== "ready") return;
                clearTimeout(timeout);
                resolve();
            };
            node.addEventListener("processorerror", () => {
                clearTimeout(timeout);
                reject(new Error("Speech cleanup stopped."));
                unavailable();
            });
        });
        node.connect(context.destination);
        await ready;
        worklet = node;
        route();
    }

    function start() {
        if (!failed && toggle.checked && !context) {
            try {
                try { context = new AudioContext({ sampleRate: 48000 }); }
                catch { context = new AudioContext(); }
                context.addEventListener("statechange", route);
                if (navigator.audioSession?.type === "auto") {
                    navigator.audioSession.type = "playback";
                }
            } catch {
                unavailable();
                return;
            }
        }
        if (context && (source || toggle.checked) && context.state !== "running") {
            context.resume().catch(unavailable);
        }
        if (context && toggle.checked && !failed && !connecting) {
            connecting = prepare().catch(unavailable);
        }
        route();
    }

    function reset() {
        worklet?.port.postMessage("reset");
    }

    // A media element can only be connected to one source node. Keep that
    // connection for the next play, but stop processing silence after dismissal.
    async function stop() {
        reset();
        if (!context) return;
        await connecting;
        if (audio.hasAttribute('src') || context.state !== 'running') return;
        try {
            await context.suspend();
            if (!audio.paused) start();
        } catch { /* Some devices manage the AudioContext lifecycle themselves. */ }
    }

    if (!AudioContext || typeof AudioWorkletNode === "undefined" ||
        typeof WebAssembly === "undefined" || !WebAssembly.compileStreaming) unavailable();
    toggle.addEventListener("change", start);
    audio.addEventListener("seeking", reset);
    audio.addEventListener("play", start);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && !audio.paused) start();
    });
    return { start, reset, stop };
}
