/**
 * src/editor.js
 * ============================================================================
 * Editor local de SOP do PlainSOP:
 *   - Carrega guias e passos do IndexedDB (100% offline).
 *   - Permite editar títulos, legendas, reordenar/excluir passos e anexar prints.
 *   - TARJA IRREVERSÍVEL REAL NO `<canvas>`:
 *       Quando o usuário arrasta o mouse sobre um print (ou usa Auto-PII Pro),
 *       os pixels originais dentro do `<canvas>` são sobrescritos por blocos
 *       pixelados ou barra sólida opaca, e um NOVO PNG (`canvas.toBlob`) substitui
 *       o `screenshotBlob` no IndexedDB — destruindo os dados sensíveis de verdade.
 *   - Exportação local em Markdown, HTML autossuficiente e Print-to-PDF.
 *   - Pedido discreto de review exibido SOMENTE após a 3ª exportação concluída.
 * ============================================================================
 */

import { openExtensionPage } from "./shared/api.js";
import {
  listGuides,
  getGuide,
  createGuide,
  updateGuide,
  deleteGuide,
  listSteps,
  addStep,
  updateStep,
  deleteStep,
  reorderSteps
} from "./shared/db.js";
import { redactPiiInText, containsPii } from "./shared/pii-regex.js";
import {
  buildMarkdownExport,
  buildStandaloneHtmlExport,
  triggerLocalDownload,
  slugifyFilename
} from "./shared/exporters.js";
import {
  getLocalSettings,
  updateLocalSettings,
  isProPlan,
  recordSuccessfulExport
} from "./shared/license.js";

const sidebarGuides = document.getElementById("sidebarGuides");
const sidebarPlanBadge = document.getElementById("sidebarPlanBadge");
const newGuideBtn = document.getElementById("newGuideBtn");
const openOnboardingBtn = document.getElementById("openOnboardingBtn");
const guideTitleInput = document.getElementById("guideTitle");
const guideMeta = document.getElementById("guideMeta");
const redactModeSelect = document.getElementById("redactModeSelect");
const autoPiiBtn = document.getElementById("autoPiiBtn");
const copyMdBtn = document.getElementById("copyMdBtn");
const exportMdBtn = document.getElementById("exportMdBtn");
const exportHtmlBtn = document.getElementById("exportHtmlBtn");
const printPdfBtn = document.getElementById("printPdfBtn");
const statusToast = document.getElementById("statusToast");
const reviewBanner = document.getElementById("reviewBanner");
const dismissReviewBtn = document.getElementById("dismissReviewBtn");
const stepsContainer = document.getElementById("stepsContainer");
const addManualStepBtn = document.getElementById("addManualStepBtn");
const printTitle = document.getElementById("printTitle");
const printMeta = document.getElementById("printMeta");
const plgPrintFooter = document.getElementById("plgPrintFooter");

let currentGuideId = null;
let currentGuide = null;
let currentSteps = [];
let currentSettings = null;
let toastTimer = null;

function showToast(message) {
  statusToast.textContent = message;
  statusToast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    statusToast.classList.add("hidden");
  }, 4200);
}

/**
 * Aplica pixelização real (média de cores por blocos 12x12) ou barra sólida
 * diretamente sobre os pixels de uma região do `<canvas>`, destruindo o conteúdo original.
 */
function burnRedactionOntoCanvas(canvas, rx, ry, rw, rh, mode) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(canvas.width - x, Math.ceil(rw));
  const h = Math.min(canvas.height - y, Math.ceil(rh));
  if (w < 4 || h < 4) return;

  if (mode === "solid") {
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(x, y, w, h);
    return;
  }

  // Pixelização destrutiva real (lê os pixels da área, calcula cor média de cada bloco
  // e pinta retângulos opacos sólidos por cima — irreversível após exportar o PNG).
  const blockSize = Math.max(10, Math.round(Math.min(canvas.width, canvas.height) / 90));
  const imageData = ctx.getImageData(x, y, w, h);
  const pixels = imageData.data;

  for (let by = 0; by < h; by += blockSize) {
    for (let bx = 0; bx < w; bx += blockSize) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;

      const bw = Math.min(blockSize, w - bx);
      const bh = Math.min(blockSize, h - by);

      for (let py = 0; py < bh; py += 1) {
        for (let px = 0; px < bw; px += 1) {
          const offset = ((by + py) * w + (bx + px)) * 4;
          r += pixels[offset];
          g += pixels[offset + 1];
          b += pixels[offset + 2];
          count += 1;
        }
      }

      if (count > 0) {
        ctx.fillStyle = `rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`;
        ctx.fillRect(x + bx, y + by, bw, bh);
      }
    }
  }
}

/**
 * Converte o conteúdo atual do `<canvas>` em um novo `Blob` PNG limpo.
 */
function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

/**
 * Carrega um `Blob` PNG no `<canvas>` e desenha o marcador discreto do clique (se existir).
 */
async function drawStepImageOnCanvas(canvas, step) {
  if (!step.screenshotBlob) return;
  const imgUrl = URL.createObjectURL(step.screenshotBlob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imgUrl;
    });

    canvas.width = img.naturalWidth || 1280;
    canvas.height = img.naturalHeight || 720;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    // Desenha marcador visual de clique se houver coordenadas e ainda não tiver sido queimado
    if (typeof step.clickX === "number" && typeof step.clickY === "number" && !step.isRedacted) {
      const cx = step.clickX * canvas.width;
      const cy = step.clickY * canvas.height;
      const radius = Math.max(14, Math.round(canvas.width * 0.014));
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(29, 78, 216, 0.22)";
      ctx.fill();
      ctx.lineWidth = Math.max(3, Math.round(radius * 0.22));
      ctx.strokeStyle = "#1D4ED8";
      ctx.stroke();
      ctx.restore();
    }
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

/**
 * Anexa interação de arrastar (pointerdown -> pointermove -> pointerup) para o usuário
 * desenhar tarjas permanentes diretamente sobre os pixels do `<canvas>`.
 */
function attachCanvasRedactionHandlers(canvas, step, badgeEl) {
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let snapshot = null;

  const toCanvasCoords = (evt) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY
    };
  };

  canvas.addEventListener("pointerdown", (evt) => {
    if (evt.button !== 0) return;
    dragging = true;
    canvas.setPointerCapture(evt.pointerId);
    const pos = toCanvasCoords(evt);
    startX = pos.x;
    startY = pos.y;
    const ctx = canvas.getContext("2d");
    snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
  });

  canvas.addEventListener("pointermove", (evt) => {
    if (!dragging || !snapshot) return;
    const pos = toCanvasCoords(evt);
    const ctx = canvas.getContext("2d");
    ctx.putImageData(snapshot, 0, 0);
    const rx = Math.min(startX, pos.x);
    const ry = Math.min(startY, pos.y);
    const rw = Math.abs(pos.x - startX);
    const rh = Math.abs(pos.y - startY);
    ctx.save();
    ctx.strokeStyle = "#B45309";
    ctx.lineWidth = Math.max(2, Math.round(canvas.width / 400));
    ctx.fillStyle = "rgba(180, 83, 9, 0.25)";
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  });

  canvas.addEventListener("pointerup", async (evt) => {
    if (!dragging || !snapshot) return;
    dragging = false;
    try {
      canvas.releasePointerCapture(evt.pointerId);
    } catch (_e) {}

    const pos = toCanvasCoords(evt);
    const ctx = canvas.getContext("2d");
    ctx.putImageData(snapshot, 0, 0);
    snapshot = null;

    const rx = Math.min(startX, pos.x);
    const ry = Math.min(startY, pos.y);
    const rw = Math.abs(pos.x - startX);
    const rh = Math.abs(pos.y - startY);
    if (rw < 6 || rh < 6) return;

    burnRedactionOntoCanvas(canvas, rx, ry, rw, rh, redactModeSelect.value);

    // Sobrescreve o Blob PNG salvo no IndexedDB com os novos pixels permanentemente borrados
    const redactedBlob = await canvasToPngBlob(canvas);
    if (redactedBlob) {
      step.screenshotBlob = redactedBlob;
      step.isRedacted = true;
      await updateStep(step.id, { screenshotBlob: redactedBlob, isRedacted: true });
      badgeEl.classList.remove("hidden");
      showToast("Redaction burned permanently into screenshot pixels.");
    }
  });
}

async function renderSidebar() {
  const guides = await listGuides();
  while (sidebarGuides.firstChild) {
    sidebarGuides.removeChild(sidebarGuides.firstChild);
  }

  for (const g of guides) {
    const li = document.createElement("li");
    li.className = "sidebar-item" + (g.id === currentGuideId ? " active" : "");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sidebar-item-btn";

    const t = document.createElement("span");
    t.className = "sidebar-item-title";
    t.textContent = g.title || "Untitled SOP Guide";

    const m = document.createElement("span");
    m.className = "sidebar-item-meta";
    const cnt = g.stepCount || 0;
    m.textContent = `${cnt} step${cnt === 1 ? "" : "s"}`;

    btn.appendChild(t);
    btn.appendChild(m);
    btn.addEventListener("click", () => loadGuide(g.id));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "sidebar-del-btn";
    del.textContent = "×";
    del.title = "Delete guide";
    del.setAttribute("aria-label", `Delete ${g.title}`);
    del.addEventListener("click", async () => {
      await deleteGuide(g.id);
      if (g.id === currentGuideId) {
        currentGuideId = null;
      }
      await initEditor();
    });

    li.appendChild(btn);
    li.appendChild(del);
    sidebarGuides.appendChild(li);
  }
}

async function renderSteps() {
  while (stepsContainer.firstChild) {
    stepsContainer.removeChild(stepsContainer.firstChild);
  }

  if (!currentGuide) {
    const empty = document.createElement("div");
    empty.className = "card step-card";
    const p = document.createElement("p");
    p.textContent =
      "No local guide selected. Record a workflow from the PlainSOP toolbar icon or click + New to start a manual SOP.";
    empty.appendChild(p);
    stepsContainer.appendChild(empty);
    return;
  }

  guideTitleInput.value = currentGuide.title || "Untitled SOP Guide";
  const countText = `${currentSteps.length} step${currentSteps.length === 1 ? "" : "s"} · Saved locally`;
  guideMeta.textContent = countText;
  printTitle.textContent = guideTitleInput.value;
  printMeta.textContent = `Offline SOP Guide · ${currentSteps.length} steps`;

  if (currentSteps.length === 0) {
    const empty = document.createElement("div");
    empty.className = "card step-card";
    const p = document.createElement("p");
    p.textContent = "This guide has no steps yet. Click '+ Add Manual Step' below to add your first instruction.";
    empty.appendChild(p);
    stepsContainer.appendChild(empty);
    return;
  }

  for (let i = 0; i < currentSteps.length; i += 1) {
    const step = currentSteps[i];
    const card = document.createElement("article");
    card.className = "card step-card";

    // Cabeçalho do passo: número, legenda editável e botões de ordem/exclusão
    const head = document.createElement("div");
    head.className = "step-header";

    const badgeNum = document.createElement("span");
    badgeNum.className = "step-index";
    badgeNum.textContent = String(i + 1);

    const captionInput = document.createElement("input");
    captionInput.type = "text";
    captionInput.className = "caption-input";
    captionInput.value = step.caption || "";
    captionInput.setAttribute("aria-label", `Step ${i + 1} description`);
    captionInput.addEventListener("change", async () => {
      step.caption = captionInput.value.trim() || `Step ${i + 1}`;
      await updateStep(step.id, { caption: step.caption });
      showToast(`Saved Step ${i + 1}.`);
    });

    const redactedBadge = document.createElement("span");
    redactedBadge.className = "badge badge-warning" + (step.isRedacted ? "" : " hidden");
    redactedBadge.textContent = "PII Redacted";

    const controls = document.createElement("div");
    controls.className = "step-controls no-print";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "btn btn-subtle btn-sm";
    upBtn.textContent = "↑";
    upBtn.title = "Move step up";
    upBtn.disabled = i === 0;
    upBtn.addEventListener("click", async () => {
      const ids = currentSteps.map((s) => s.id);
      [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
      await reorderSteps(currentGuideId, ids);
      await loadGuide(currentGuideId);
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "btn btn-subtle btn-sm";
    downBtn.textContent = "↓";
    downBtn.title = "Move step down";
    downBtn.disabled = i === currentSteps.length - 1;
    downBtn.addEventListener("click", async () => {
      const ids = currentSteps.map((s) => s.id);
      [ids[i], ids[i + 1]] = [ids[i + 1], ids[i]];
      await reorderSteps(currentGuideId, ids);
      await loadGuide(currentGuideId);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-subtle btn-sm";
    delBtn.textContent = "Remove";
    delBtn.addEventListener("click", async () => {
      await deleteStep(currentGuideId, step.id);
      await loadGuide(currentGuideId);
      showToast("Step removed.");
    });

    controls.appendChild(upBtn);
    controls.appendChild(downBtn);
    controls.appendChild(delBtn);

    head.appendChild(badgeNum);
    head.appendChild(captionInput);
    head.appendChild(redactedBadge);
    head.appendChild(controls);
    card.appendChild(head);

    // Área do screenshot `<canvas>` (ou slot para anexar imagem local)
    if (step.screenshotBlob) {
      const frame = document.createElement("div");
      frame.className = "shot-frame";

      const canvas = document.createElement("canvas");
      canvas.className = "shot-canvas";
      frame.appendChild(canvas);
      card.appendChild(frame);

      const bar = document.createElement("div");
      bar.className = "shot-caption-bar no-print";
      const hint = document.createElement("span");
      const piiCount = Array.isArray(step.piiBoxes) ? step.piiBoxes.length : 0;
      hint.textContent =
        piiCount > 0
          ? `Drag on image to blur permanently · ${piiCount} PII region${piiCount === 1 ? "" : "s"} detected locally`
          : "Drag on image to permanently overwrite sensitive pixels";
      bar.appendChild(hint);
      card.appendChild(bar);

      await drawStepImageOnCanvas(canvas, step);
      attachCanvasRedactionHandlers(canvas, step, redactedBadge);
    } else {
      const slot = document.createElement("div");
      slot.className = "upload-slot no-print";

      const txt = document.createElement("span");
      txt.textContent = "Optional: attach a local PNG/JPG screenshot to blur and include in exports.";

      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "image/png,image/jpeg,image/webp";
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        await updateStep(step.id, { screenshotBlob: file, isRedacted: false });
        await loadGuide(currentGuideId);
      });

      slot.appendChild(txt);
      slot.appendChild(fileInput);
      card.appendChild(slot);
    }

    stepsContainer.appendChild(card);
  }
}

async function loadGuide(guideId) {
  currentGuideId = guideId;
  currentGuide = guideId ? await getGuide(guideId) : null;
  currentSteps = guideId ? await listSteps(guideId) : [];
  await renderSidebar();
  await renderSteps();
}

async function handleAfterExport(exportLabel) {
  const { shouldShowReviewPrompt } = await recordSuccessfulExport();
  if (shouldShowReviewPrompt) {
    reviewBanner.classList.remove("hidden");
  }
  showToast(`${exportLabel} exported locally.`);
}

guideTitleInput.addEventListener("change", async () => {
  if (!currentGuideId) return;
  const clean = guideTitleInput.value.trim() || "Untitled SOP Guide";
  currentGuide = await updateGuide(currentGuideId, { title: clean });
  printTitle.textContent = clean;
  await renderSidebar();
  showToast("Guide title updated.");
});

autoPiiBtn.addEventListener("click", async () => {
  if (!currentGuideId) return;
  currentSettings = await getLocalSettings();

  if (!isProPlan(currentSettings)) {
    const detectedBoxes = currentSteps.reduce(
      (sum, s) => sum + (Array.isArray(s.piiBoxes) ? s.piiBoxes.length : 0),
      0
    );
    const detectedTexts = currentSteps.filter((s) => containsPii(s.caption)).length;
    showToast(
      `Auto-PII Regex Blur is a Solo Pro feature (${detectedBoxes} screen region(s) & ${detectedTexts} caption match(es) detected). Manual canvas drag-blur is unlimited in Free!`
    );
    return;
  }

  // Modo Pro: borra automaticamente todas as caixas PII capturadas + legendas
  let redactedCount = 0;
  for (const step of currentSteps) {
    let changed = false;
    if (containsPii(step.caption)) {
      step.caption = redactPiiInText(step.caption);
      changed = true;
    }

    if (step.screenshotBlob && Array.isArray(step.piiBoxes) && step.piiBoxes.length > 0) {
      const offscreen = document.createElement("canvas");
      await drawStepImageOnCanvas(offscreen, step);
      for (const box of step.piiBoxes) {
        burnRedactionOntoCanvas(
          offscreen,
          box.x * offscreen.width,
          box.y * offscreen.height,
          box.w * offscreen.width,
          box.h * offscreen.height,
          redactModeSelect.value
        );
      }
      const newBlob = await canvasToPngBlob(offscreen);
      if (newBlob) {
        step.screenshotBlob = newBlob;
        step.isRedacted = true;
        changed = true;
      }
    }

    if (changed) {
      redactedCount += 1;
      await updateStep(step.id, {
        caption: step.caption,
        screenshotBlob: step.screenshotBlob,
        isRedacted: step.isRedacted
      });
    }
  }

  await loadGuide(currentGuideId);
  showToast(
    redactedCount > 0
      ? `Auto-PII Blur permanently redacted ${redactedCount} step(s).`
      : "No unredacted PII patterns detected in this guide."
  );
});

copyMdBtn.addEventListener("click", async () => {
  if (!currentGuide) return;
  const md = await buildMarkdownExport(currentGuide, currentSteps, currentSettings, { embedImages: false });
  await navigator.clipboard.writeText(md);
  await handleAfterExport("Markdown copied to clipboard and");
});

exportMdBtn.addEventListener("click", async () => {
  if (!currentGuide) return;
  const md = await buildMarkdownExport(currentGuide, currentSteps, currentSettings, { embedImages: false });
  triggerLocalDownload(md, `${slugifyFilename(currentGuide.title)}.md`, "text/markdown;charset=utf-8");
  await handleAfterExport("Markdown (.md)");
});

exportHtmlBtn.addEventListener("click", async () => {
  if (!currentGuide) return;
  const html = await buildStandaloneHtmlExport(currentGuide, currentSteps, currentSettings);
  triggerLocalDownload(html, `${slugifyFilename(currentGuide.title)}.html`, "text/html;charset=utf-8");
  await handleAfterExport("Standalone HTML (.html)");
});

printPdfBtn.addEventListener("click", async () => {
  if (!currentGuide) return;
  window.print();
  await handleAfterExport("Print-to-PDF dialog");
});

addManualStepBtn.addEventListener("click", async () => {
  if (!currentGuideId) {
    const g = await createGuide({ title: "New SOP Guide" });
    currentGuideId = g.id;
  }
  await addStep(currentGuideId, {
    actionType: "manual",
    caption: `Step ${currentSteps.length + 1}: Describe this action`,
    screenshotBlob: null
  });
  await loadGuide(currentGuideId);
});

newGuideBtn.addEventListener("click", async () => {
  const g = await createGuide({ title: "Untitled SOP Guide" });
  await loadGuide(g.id);
  showToast("Created new local guide.");
});

openOnboardingBtn.addEventListener("click", async () => {
  await openExtensionPage("src/onboarding.html");
});

dismissReviewBtn.addEventListener("click", async () => {
  await updateLocalSettings({ reviewPromptDismissed: true });
  reviewBanner.classList.add("hidden");
});

async function initEditor() {
  currentSettings = await getLocalSettings();
  const pro = isProPlan(currentSettings);
  sidebarPlanBadge.textContent =
    currentSettings.planTier === "agency"
      ? "Agency Plan"
      : currentSettings.planTier === "solo_pro"
      ? "Solo Pro"
      : "Free Plan";

  if (pro) {
    plgPrintFooter.classList.add("hidden");
  } else {
    plgPrintFooter.classList.remove("hidden");
  }

  if (currentSettings.exportCount >= 3 && !currentSettings.reviewPromptDismissed) {
    reviewBanner.classList.remove("hidden");
  }

  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get("guideId");
  const guides = await listGuides();

  if (requestedId && guides.some((g) => g.id === requestedId)) {
    await loadGuide(requestedId);
  } else if (guides.length > 0) {
    await loadGuide(guides[0].id);
  } else {
    await loadGuide(null);
  }
}

initEditor();
