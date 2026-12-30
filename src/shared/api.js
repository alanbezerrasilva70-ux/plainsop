/**
 * src/shared/api.js
 * ============================================================================
 * Wrapper único de compatibilidade entre navegadores (Manifest V3):
 *   - Firefox (Gecko) expõe a API padronizada `browser.*` (baseada em Promises).
 *   - Microsoft Edge, Opera / Opera GX e Chrome (Chromium) expõem `chrome.*`.
 *
 * Comentários em PT-BR para estudo e manutenção.
 * ============================================================================
 */

export const extApi = globalThis.browser ?? globalThis.chrome;

/**
 * Lê chaves do armazenamento local da extensão (`storage.local`).
 * Funciona de forma uniforme tanto no Firefox quanto no Edge/Opera.
 */
export async function storageGet(keys) {
  return await extApi.storage.local.get(keys);
}

/**
 * Salva um objeto chave/valor no `storage.local` (100% offline na máquina do usuário).
 */
export async function storageSet(items) {
  return await extApi.storage.local.set(items);
}

/**
 * Retorna a aba ativa na janela atual.
 */
export async function getActiveTab() {
  const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

/**
 * Abre uma página interna da extensão (ex.: `src/editor.html` ou `src/onboarding.html`).
 */
export async function openExtensionPage(relativePath) {
  const url = extApi.runtime.getURL(relativePath);
  return await extApi.tabs.create({ url });
}

/**
 * Captura um screenshot PNG da área visível da janela atual.
 * Exige apenas a permissão mínima `activeTab` (concedida quando o usuário clica na extensão).
 */
export async function captureVisibleTabPng(windowId) {
  return await extApi.tabs.captureVisibleTab(windowId ?? null, { format: "png" });
}

/**
 * Injeta um arquivo de script sob demanda na aba ativa (sem precisar de `<all_urls>`).
 */
export async function injectScriptFile(tabId, filePath) {
  return await extApi.scripting.executeScript({
    target: { tabId },
    files: [filePath]
  });
}

/**
 * Envia uma mensagem para o background/service worker ou para outro script da extensão.
 */
export async function sendRuntimeMessage(payload) {
  return await extApi.runtime.sendMessage(payload);
}

/**
 * Envia uma mensagem diretamente para o content-script injetado em uma aba específica.
 */
export async function sendTabMessage(tabId, payload) {
  return await extApi.tabs.sendMessage(tabId, payload);
}

/**
 * Verifica se a URL da aba atual é uma página interna protegida do navegador.
 * Extensões MV3 nunca têm permissão para injetar scripts nessas páginas por segurança.
 */
export function isRestrictedBrowserUrl(url) {
  if (!url || typeof url !== "string") {
    return true;
  }
  const blockedPrefixes = [
    "chrome://",
    "chrome-extension://",
    "edge://",
    "extension://",
    "opera://",
    "about:",
    "moz-extension://",
    "view-source:",
    "devtools://",
    "https://microsoftedge.microsoft.com/addons",
    "https://addons.mozilla.org",
    "https://addons.opera.com",
    "https://chrome.google.com/webstore",
    "https://chromewebstore.google.com"
  ];
  const lower = url.toLowerCase();
  return blockedPrefixes.some((prefix) => lower.startsWith(prefix));
}

/**
 * Atualiza o pequeno selo (badge) sobre o ícone da extensão na barra do navegador.
 */
export async function setActionBadge(text, backgroundColor) {
  if (!extApi.action) return;
  await extApi.action.setBadgeText({ text: text ?? "" });
  if (backgroundColor) {
    await extApi.action.setBadgeBackgroundColor({ color: backgroundColor });
  }
}

/**
 * Solicita (somente sob demanda, em clique explícito do usuário) permissão de host
 * para um domínio específico (ex.: `https://payhip.com/*` para validar License Key).
 * Usuários do plano Free nunca veem esse pedido nem geram tráfego de rede.
 */
export async function ensureOriginPermission(originPattern) {
  if (!extApi.permissions || typeof extApi.permissions.contains !== "function") {
    return true;
  }
  try {
    const alreadyGranted = await extApi.permissions.contains({
      origins: [originPattern]
    });
    if (alreadyGranted) return true;
    return Boolean(
      await extApi.permissions.request({
        origins: [originPattern]
      })
    );
  } catch (_err) {
    return false;
  }
}
