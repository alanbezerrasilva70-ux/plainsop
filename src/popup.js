/**
 * src/popup.js
 * ============================================================================
 * Lógica do painel popup (340px) da extensão PlainSOP.
 * Controla início/parada de gravação, exibe guias salvos no IndexedDB e
 * trata páginas restritas do navegador com avisos claros (sem falhar em silêncio).
 * ============================================================================
 */

import { sendRuntimeMessage, openExtensionPage } from "./shared/api.js";
import { listGuides, deleteGuide } from "./shared/db.js";
import { FREE_STEP_LIMIT, isProPlan } from "./shared/license.js";

const planBadge = document.getElementById("planBadge");
const alertBox = document.getElementById("alertBox");
const idlePanel = document.getElementById("idlePanel");
const recordingPanel = document.getElementById("recordingPanel");
const guideTitleInput = document.getElementById("guideTitleInput");
const startBtn = document.getElementById("startBtn");
const resumeTabBtn = document.getElementById("resumeTabBtn");
const stopBtn = document.getElementById("stopBtn");
const recCounter = document.getElementById("recCounter");
const guidesList = document.getElementById("guidesList");
const emptyGuides = document.getElementById("emptyGuides");
const openEditorBtn = document.getElementById("openEditorBtn");
const onboardingBtn = document.getElementById("onboardingBtn");

function showAlert(message) {
  if (!message) {
    alertBox.classList.add("hidden");
    alertBox.textContent = "";
    return;
  }
  alertBox.textContent = message;
  alertBox.classList.remove("hidden");
}

function updatePlanBadge(settings) {
  if (settings.planTier === "agency") {
    planBadge.textContent = "Agency";
  } else if (settings.planTier === "solo_pro") {
    planBadge.textContent = "Solo Pro";
  } else {
    planBadge.textContent = "Free";
  }
}

function renderRecordingState(settings, stepCount) {
  const pro = isProPlan(settings);
  if (settings.recordingActive) {
    idlePanel.classList.add("hidden");
    recordingPanel.classList.remove("hidden");
    recCounter.textContent = pro
      ? `Recording — ${stepCount} step${stepCount === 1 ? "" : "s"} (Unlimited)`
      : `Recording — ${stepCount} / ${FREE_STEP_LIMIT} steps`;
  } else {
    recordingPanel.classList.add("hidden");
    idlePanel.classList.remove("hidden");
  }
}

async function renderRecentGuides() {
  const guides = await listGuides();
  // Limpa lista sem usar innerHTML
  while (guidesList.firstChild) {
    guidesList.removeChild(guidesList.firstChild);
  }

  if (guides.length === 0) {
    emptyGuides.classList.remove("hidden");
    return;
  }

  emptyGuides.classList.add("hidden");
  const topGuides = guides.slice(0, 6);

  for (const guide of topGuides) {
    const li = document.createElement("li");
    li.className = "guide-row";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "guide-open-btn";

    const titleSpan = document.createElement("span");
    titleSpan.className = "guide-row-title";
    titleSpan.textContent = guide.title || "Untitled SOP Guide";

    const metaSpan = document.createElement("span");
    metaSpan.className = "guide-row-meta";
    const count = guide.stepCount || 0;
    metaSpan.textContent = `${count} step${count === 1 ? "" : "s"} · Local`;

    openBtn.appendChild(titleSpan);
    openBtn.appendChild(metaSpan);
    openBtn.addEventListener("click", async () => {
      await openExtensionPage(`src/editor.html?guideId=${encodeURIComponent(guide.id)}`);
      window.close();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "guide-del-btn";
    delBtn.title = "Delete local guide";
    delBtn.setAttribute("aria-label", `Delete ${guide.title}`);
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", async () => {
      await deleteGuide(guide.id);
      await renderRecentGuides();
    });

    li.appendChild(openBtn);
    li.appendChild(delBtn);
    guidesList.appendChild(li);
  }
}

async function refreshPopup() {
  try {
    const response = await sendRuntimeMessage({ type: "GET_STATUS" });
    if (response && response.ok) {
      updatePlanBadge(response.settings);
      renderRecordingState(response.settings, response.stepCount || 0);
    }
  } catch (_err) {
    showAlert("Could not read extension status. Reload the page and try again.");
  }
  await renderRecentGuides();
}

startBtn.addEventListener("click", async () => {
  showAlert("");
  startBtn.disabled = true;
  try {
    const response = await sendRuntimeMessage({
      type: "START_RECORDING",
      title: guideTitleInput.value
    });
    if (!response || !response.ok) {
      showAlert(response?.error || "Unable to start recording on this tab.");
      return;
    }
    guideTitleInput.value = "";
    await refreshPopup();
    // Fecha o popup suavemente para o usuário clicar direto na página
    window.close();
  } catch (_err) {
    showAlert("Could not start recording on this tab. Open a standard webpage and try again.");
  } finally {
    startBtn.disabled = false;
  }
});

resumeTabBtn.addEventListener("click", async () => {
  showAlert("");
  resumeTabBtn.disabled = true;
  try {
    const res = await sendRuntimeMessage({ type: "RESUME_ON_TAB" });
    if (!res || !res.ok) {
      showAlert(res?.error || "Could not attach recorder to this tab.");
      return;
    }
    window.close();
  } finally {
    resumeTabBtn.disabled = false;
  }
});

stopBtn.addEventListener("click", async () => {
  stopBtn.disabled = true;
  try {
    await sendRuntimeMessage({ type: "STOP_RECORDING", openEditor: true });
    window.close();
  } finally {
    stopBtn.disabled = false;
  }
});

openEditorBtn.addEventListener("click", async () => {
  await openExtensionPage("src/editor.html");
  window.close();
});

onboardingBtn.addEventListener("click", async () => {
  await openExtensionPage("src/onboarding.html");
  window.close();
});

refreshPopup();
