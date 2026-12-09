import { createOCREngine } from "tesseract-wasm";
let engine = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === "init") {
      engine = await createOCREngine({ wasmBinary: m.wasm });
      engine.loadModel(m.model);
      self.postMessage({ type: "ready" });
    } else if (m.type === "ocr") {
      engine.loadImage(m.image);
      const words = engine.getTextBoxes("word", (p) => self.postMessage({ type: "progress", id: m.id, p }));
      self.postMessage({ type: "result", id: m.id, words });
    }
  } catch (err) {
    self.postMessage({ type: "error", id: m.id, message: String((err && err.message) || err) });
  }
};
