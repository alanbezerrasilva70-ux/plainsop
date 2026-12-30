/**
 * src/background.js
 * ============================================================================
 * Script de fundo (Service Worker no Edge/Opera; Event Script no Firefox MV3).
 *
 * Responsabilidades:
 *   1. Abrir `src/onboarding.html` automaticamente UMA única vez na instalação
 *      inicial (`details.reason === "install"`), nunca em atualizações.
 *   2. Coordenar o estado de gravação (`START_RECORDING` / `STOP_RECORDING`):
 *      - Valida se a aba não é página interna restrita (`edge://`, `about:`, lojas).
 *      - Injeta `src/content-script.js` sob demanda (`scripting.executeScript`).
 *      - Re-injeta automaticamente em navegações na mesma origem (`tabs.onUpdated`),
 *        mantendo a gravação viva quando o usuário clica em links internos (ex.: Wikipedia).
 *      - Ao receber cada evento de passo do content-script, captura o print da aba
 *        visível (`captureVisibleTab`) e salva o passo + Blob PNG no IndexedDB local.
 *      - Aplica o limite de 12 passos no plano gratuito e avisa com transparência.
 * ============================================================================
 */

import {
  extApi,
  getActiveTab,
  openExtensionPage,
  captureVisibleTabPng,
  injectScriptFile,
  sendTabMessage,
  isRestrictedBrowserUrl,
  setActionBadge
} from "./shared/api.js";
import { createGuide, addStep, listSteps, dataUrlToBlob } from "./shared/db.js";
import {
  FREE_STEP_LIMIT,
  getLocalSettings,
  updateLocalSettings,
  isProPlan
} from "./shared/license.js";

/**
 * Abre a página de boas-vindas (`onboarding.html`) apenas na 1ª instalação.
 */
extApi.runtime.onInstalled.addListener((details) => {
  if (details && details.reason === "install") {
    openExtensionPage("src/onboarding.html").catch((err) => {
      console.warn("[PlainSOP] Could not open onboarding page:", err);
    });
  }
});

/**
 * Re-injeta o gravador automaticamente quando a aba ativa navega para outra página
 * dentro da mesma origem (ex.: clique em links internos da Wikipédia ou de um sistema web).
 */
if (extApi.tabs && extApi.tabs.onUpdated) {
  extApi.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status !== "complete") return;
    try {
      const settings = await getLocalSettings();
      if (!settings.recordingActive || settings.activeTabId !== tabId) return;
      if (isRestrictedBrowserUrl(tab?.url)) return;

      await injectScriptFile(tabId, "src/content-script.js");
      const steps = settings.activeGuideId ? await listSteps(settings.activeGuideId) : [];
      await sendTabMessage(tabId, {
        type: "PLAINSOP_ACTIVATE",
        guideId: settings.activeGuideId,
        stepCount: steps.length
      });
    } catch (_err) {
      // Se o usuário navegou para um domínio diferente (cross-origin), o navegador
      // revoga `activeTab` por segurança; o botão "Resume on This Tab" no popup reativa.
    }
  });
}

/**
 * Inicia uma sessão de gravação local na aba ativa.
 */
async function handleStartRecording(customTitle) {
  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    return { ok: false, error: "No active browser tab found." };
  }

  if (isRestrictedBrowserUrl(tab.url)) {
    return {
      ok: false,
      restricted: true,
      error:
        "Browser internal pages (such as edge://, about:, opera://, or add-on stores) cannot be recorded for security reasons. Switch to any regular website tab and try again."
    };
  }

  const safeTitle =
    (customTitle && customTitle.trim()) ||
    (tab.title ? `${tab.title.slice(0, 60)} — SOP` : "Untitled SOP Guide");

  // Cria o guia no IndexedDB local
  const guide = await createGuide({ title: safeTitle, templateType: "recorded" });

  // Atualiza o estado ANTES de injetar para nunca perder o primeiro clique
  await updateLocalSettings({
    recordingActive: true,
    activeGuideId: guide.id,
    activeTabId: tab.id
  });

  // Injeta o content-script sob demanda (sem pedir `<all_urls>`)
  try {
    await injectScriptFile(tab.id, "src/content-script.js");
  } catch (_err) {
    await updateLocalSettings({ recordingActive: false, activeTabId: null });
    return {
      ok: false,
      restricted: true,
      error:
        "Unable to attach recorder to this tab. Open a standard web page (http:// or https://) and click Start Recording again."
    };
  }

  await setActionBadge("REC", "#B91C1C");

  try {
    await sendTabMessage(tab.id, {
      type: "PLAINSOP_ACTIVATE",
      guideId: guide.id,
      stepCount: 0
    });
  } catch (_err) {
    // O script já inicia ativo logo após a injeção.
  }

  return { ok: true, guideId: guide.id, title: guide.title };
}

/**
 * Re-anexa o gravador na aba atual caso o usuário tenha mudado de aba ou de domínio
 * durante uma gravação em andamento (restaurando a permissão mínima `activeTab`).
 */
async function handleResumeOnActiveTab() {
  const settings = await getLocalSettings();
  if (!settings.recordingActive || !settings.activeGuideId) {
    return { ok: false, error: "No recording session is currently active." };
  }

  const tab = await getActiveTab();
  if (!tab || !tab.id || isRestrictedBrowserUrl(tab.url)) {
    return { ok: false, error: "Switch to a regular website tab to resume recording." };
  }

  try {
    await injectScriptFile(tab.id, "src/content-script.js");
    await updateLocalSettings({ activeTabId: tab.id });
    const steps = await listSteps(settings.activeGuideId);
    await sendTabMessage(tab.id, {
      type: "PLAINSOP_ACTIVATE",
      guideId: settings.activeGuideId,
      stepCount: steps.length
    });
    return { ok: true, stepCount: steps.length };
  } catch (_err) {
    return { ok: false, error: "Could not attach recorder to this tab." };
  }
}

/**
 * Para a gravação ativa, limpa o badge e abre o editor local para revisão/tarja/exportação.
 */
async function handleStopRecording({ openEditor = true } = {}) {
  const settings = await getLocalSettings();
  const guideId = settings.activeGuideId;
  const tabId = settings.activeTabId;

  if (tabId) {
    try {
      await sendTabMessage(tabId, { type: "PLAINSOP_DEACTIVATE" });
    } catch (_err) {
      // A aba pode ter sido fechada ou recarregada; encerramos normalmente.
    }
  }

  await updateLocalSettings({
    recordingActive: false,
    activeTabId: null
  });
  await setActionBadge("", "#1D4ED8");

  if (openEditor && guideId) {
    await openExtensionPage(`src/editor.html?guideId=${encodeURIComponent(guideId)}`);
  }

  return { ok: true, guideId };
}

/**
 * Recebe um evento de passo (clique/digitação) do content-script,
 * tira o screenshot da aba ativa e grava tudo localmente no IndexedDB.
 */
async function handleStepEvent(message, sender) {
  const settings = await getLocalSettings();
  if (!settings.recordingActive || !settings.activeGuideId) {
    return { ok: false, ignored: true };
  }

  const guideId = settings.activeGuideId;
  const existingSteps = await listSteps(guideId);
  const pro = isProPlan(settings);

  // Checa limite de 12 passos no plano gratuito
  if (!pro && existingSteps.length >= FREE_STEP_LIMIT) {
    await handleStopRecording({ openEditor: true });
    return {
      ok: false,
      limitReached: true,
      message: `Free plan limit of ${FREE_STEP_LIMIT} steps reached. Opening local editor.`
    };
  }

  // Captura o screenshot da janela ativa imediatamente
  let screenshotBlob = null;
  try {
    const windowId = sender?.tab?.windowId ?? null;
    const dataUrl = await captureVisibleTabPng(windowId);
    if (dataUrl) {
      screenshotBlob = await dataUrlToBlob(dataUrl);
    }
  } catch (err) {
    console.warn("[PlainSOP] Screenshot capture skipped on this step:", err);
  }

  const step = await addStep(guideId, {
    actionType: message.actionType || "click",
    caption: message.caption || "Click element",
    clickX: message.clickX,
    clickY: message.clickY,
    piiBoxes: message.piiBoxes || [],
    screenshotBlob,
    isRedacted: false
  });

  const newCount = existingSteps.length + 1;
  await setActionBadge(String(newCount), "#B91C1C");

  // Se acabou de bater o 12º passo no plano gratuito, encerra e abre o editor automaticamente
  if (!pro && newCount >= FREE_STEP_LIMIT) {
    await handleStopRecording({ openEditor: true });
    return { ok: true, stepId: step.id, stepCount: newCount, limitReached: true };
  }

  return { ok: true, stepId: step.id, stepCount: newCount };
}

/**
 * Roteador central de mensagens entre popup.js, content-script.js e editor.js.
 */
extApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  const run = async () => {
    switch (message.type) {
      case "START_RECORDING":
        return await handleStartRecording(message.title);
      case "RESUME_ON_TAB":
        return await handleResumeOnActiveTab();
      case "STOP_RECORDING":
        return await handleStopRecording({ openEditor: message.openEditor !== false });
      case "STEP_EVENT":
        return await handleStepEvent(message, sender);
      case "GET_STATUS": {
        const settings = await getLocalSettings();
        let stepCount = 0;
        if (settings.recordingActive && settings.activeGuideId) {
          const steps = await listSteps(settings.activeGuideId);
          stepCount = steps.length;
        }
        return { ok: true, settings, stepCount };
      }
      default:
        return { ok: false, error: "Unknown message type" };
    }
  };

  run()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));

  return true;
});
