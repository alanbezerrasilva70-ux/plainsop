/**
 * src/shared/db.js
 * ============================================================================
 * Camada de persistência 100% LOCAL usando IndexedDB.
 *
 * Por que usar IndexedDB em vez de `storage.local` para os prints?
 *   - `storage.local` tem limites rígidos de cota e serializa tudo em JSON.
 *   - `IndexedDB` armazena objetos binários (`Blob` PNG) com alta performance
 *     e capacidade para dezenas de guias com imagens em alta definição,
 *     sem nunca enviar um único byte para a internet.
 *
 * Estrutura das Object Stores (conforme ARCHITECTURE_UML.md):
 *   1. `guides`: metadados de cada guia SOP (`id`, `title`, `templateType`, `createdAt`, `updatedAt`, `stepCount`, `isTemplate`)
 *   2. `steps`: cada passo gravado (`id`, `guideId`, `orderIndex`, `actionType`, `caption`, `clickX`, `clickY`, `piiBoxes`, `screenshotBlob`, `isRedacted`, `timestamp`)
 * ============================================================================
 */

const DB_NAME = "PlainSOP_LocalDB";
const DB_VERSION = 1;
const STORE_GUIDES = "guides";
const STORE_STEPS = "steps";

let dbPromise = null;

/**
 * Abre (ou cria) o banco IndexedDB local uma única vez e reutiliza a conexão.
 */
function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORE_GUIDES)) {
        const guidesStore = db.createObjectStore(STORE_GUIDES, { keyPath: "id" });
        guidesStore.createIndex("by_updatedAt", "updatedAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_STEPS)) {
        const stepsStore = db.createObjectStore(STORE_STEPS, { keyPath: "id" });
        stepsStore.createIndex("by_guideId", "guideId", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

/**
 * Gera um identificador único local sem depender de bibliotecas externas.
 */
export function generateId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Converte uma string `data:image/png;base64,...` em `Blob` binário puro
 * sem usar `fetch()` (100% confiável em Service Workers MV3 do Edge, Opera e Firefox).
 */
export async function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || "").split(",");
  if (parts.length < 2) return null;
  const mimeMatch = parts[0].match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const binary = atob(parts[1]);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Converte um `Blob` PNG do IndexedDB em Data URL (`data:image/png;base64,...`) para exportação.
 */
export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (!blob) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Cria e salva um novo guia na store `guides`.
 */
export async function createGuide({ title, templateType = "custom", isTemplate = false } = {}) {
  const db = await openDatabase();
  const now = Date.now();
  const guide = {
    id: generateId("guide"),
    title: title || "Untitled SOP Guide",
    templateType,
    createdAt: now,
    updatedAt: now,
    stepCount: 0,
    isTemplate: Boolean(isTemplate)
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_GUIDES, "readwrite");
    tx.objectStore(STORE_GUIDES).put(guide);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return guide;
}

/**
 * Busca um guia pelo `id`.
 */
export async function getGuide(guideId) {
  const db = await openDatabase();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_GUIDES, "readonly");
    const req = tx.objectStore(STORE_GUIDES).get(guideId);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Lista todos os guias salvos localmente, ordenados do mais recente para o mais antigo.
 */
export async function listGuides() {
  const db = await openDatabase();
  const guides = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_GUIDES, "readonly");
    const req = tx.objectStore(STORE_GUIDES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  return guides.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * Atualiza campos de um guia (ex.: título ou contagem de passos).
 */
export async function updateGuide(guideId, patch) {
  const existing = await getGuide(guideId);
  if (!existing) return null;

  const updated = {
    ...existing,
    ...patch,
    updatedAt: Date.now()
  };

  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_GUIDES, "readwrite");
    tx.objectStore(STORE_GUIDES).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return updated;
}

/**
 * Remove um guia e TODOS os seus passos/imagens do IndexedDB.
 */
export async function deleteGuide(guideId) {
  const db = await openDatabase();
  const steps = await listSteps(guideId);

  await new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_GUIDES, STORE_STEPS], "readwrite");
    tx.objectStore(STORE_GUIDES).delete(guideId);
    const stepsStore = tx.objectStore(STORE_STEPS);
    for (const step of steps) {
      stepsStore.delete(step.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Adiciona um novo passo a um guia existente e atualiza `stepCount`.
 */
export async function addStep(guideId, stepData) {
  const existingSteps = await listSteps(guideId);
  const step = {
    id: generateId("step"),
    guideId,
    orderIndex: existingSteps.length,
    actionType: stepData.actionType || "click",
    caption: stepData.caption || "Perform action",
    clickX: typeof stepData.clickX === "number" ? stepData.clickX : null,
    clickY: typeof stepData.clickY === "number" ? stepData.clickY : null,
    piiBoxes: Array.isArray(stepData.piiBoxes) ? stepData.piiBoxes : [],
    screenshotBlob: stepData.screenshotBlob ?? null,
    isRedacted: Boolean(stepData.isRedacted),
    timestamp: Date.now()
  };

  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readwrite");
    tx.objectStore(STORE_STEPS).put(step);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  await updateGuide(guideId, { stepCount: existingSteps.length + 1 });
  return step;
}

/**
 * Lista todos os passos de um guia ordenados por `orderIndex`.
 */
export async function listSteps(guideId) {
  const db = await openDatabase();
  const steps = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readonly");
    const index = tx.objectStore(STORE_STEPS).index("by_guideId");
    const req = index.getAll(guideId);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  return steps.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
}

/**
 * Atualiza um passo específico (ex.: texto editado ou imagem PNG já borrada no canvas).
 */
export async function updateStep(stepId, patch) {
  const db = await openDatabase();
  const existing = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readonly");
    const req = tx.objectStore(STORE_STEPS).get(stepId);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
  if (!existing) return null;

  const updated = { ...existing, ...patch };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readwrite");
    tx.objectStore(STORE_STEPS).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  await updateGuide(existing.guideId, {});
  return updated;
}

/**
 * Exclui um passo e renumera `orderIndex` de forma sequencial (0, 1, 2...).
 */
export async function deleteStep(guideId, stepId) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readwrite");
    tx.objectStore(STORE_STEPS).delete(stepId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const remaining = await listSteps(guideId);
  await reorderSteps(guideId, remaining.map((s) => s.id));
}

/**
 * Salva a nova ordem dos passos de um guia após mover para cima/baixo ou deletar.
 */
export async function reorderSteps(guideId, orderedStepIds) {
  const currentSteps = await listSteps(guideId);
  const byId = new Map(currentSteps.map((s) => [s.id, s]));

  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STEPS, "readwrite");
    const store = tx.objectStore(STORE_STEPS);
    orderedStepIds.forEach((id, idx) => {
      const step = byId.get(id);
      if (step) {
        step.orderIndex = idx;
        store.put(step);
      }
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  await updateGuide(guideId, { stepCount: orderedStepIds.length });
}
