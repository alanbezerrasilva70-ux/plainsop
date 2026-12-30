/**
 * src/shared/license.js
 * ============================================================================
 * Gerenciamento de estado local (Plano Free / Solo Pro / Agency), contagem
 * de exportações (para o pedido discreto de review na 3ª exportação) e
 * adaptador plugável de validação de License Key (Payhip / Dodo Payments).
 *
 * REGRAS DE SEGURANÇA & PRIVACIDADE:
 *   1. Por padrão no MVP offline (`LIVE_PROVIDER = "stub"`), NENHUMA requisição
 *      externa é feita — 100% compatível com `data_collection_permissions: none`.
 *   2. Assim que você cadastrar os 3 produtos na Payhip (ou ativar Dodo Payments),
 *      basta preencher os links de checkout abaixo e o endpoint/chave pública,
 *      atualizando também `docs/privacy.html` e as notas da Firefox AMO.
 * ============================================================================
 */

import { storageGet, storageSet } from "./api.js";

export const FREE_STEP_LIMIT = 12;
export const REVIEW_PROMPT_EXPORT_THRESHOLD = 3;

/**
 * Links de checkout (substituir pelos links reais da Payhip / Dodo Payments
 * assim que os 3 produtos forem criados na loja).
 */
export const CHECKOUT_URLS = {
  soloMonthly: "https://alanbezerrasilva70-ux.github.io/plainsop/#pricing",
  soloAnnual: "https://alanbezerrasilva70-ux.github.io/plainsop/#pricing",
  agencyMonthly: "https://alanbezerrasilva70-ux.github.io/plainsop/#pricing"
};

/**
 * Configuração do provedor de validação de licença:
 *   - "stub": modo offline seguro de desenvolvimento (sem tráfego de rede).
 *   - "payhip": usa a API oficial da Payhip (requer `payhipProductKey`).
 *   - "dodo": usa a API pública de License Keys da Dodo Payments.
 */
export const LICENSE_CONFIG = {
  provider: "stub",
  payhipVerifyEndpoint: "https://payhip.com/api/v2/license/verify",
  dodoVerifyEndpoint: "https://live.dodopayments.com/licenses/validate"
};

const DEFAULT_SETTINGS = {
  recordingActive: false,
  activeGuideId: null,
  activeTabId: null,
  exportCount: 0,
  reviewPromptDismissed: false,
  planTier: "free", // "free" | "solo_pro" | "agency"
  licenseKeyHash: null,
  lastValidatedAt: null,
  agencyBrandName: "",
  agencyLogoDataUrl: null
};

/**
 * Lê as configurações locais mescladas com valores padrão seguros.
 */
export async function getLocalSettings() {
  const stored = await storageGet(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

/**
 * Atualiza parcialmente as configurações locais em `storage.local`.
 */
export async function updateLocalSettings(patch) {
  await storageSet(patch);
  return await getLocalSettings();
}

/**
 * Retorna se o usuário atual possui plano pago (Solo Pro ou Agency).
 */
export function isProPlan(settings) {
  return settings.planTier === "solo_pro" || settings.planTier === "agency";
}

/**
 * Retorna se o usuário atual possui plano Agency (logo customizado no cabeçalho).
 */
export function isAgencyPlan(settings) {
  return settings.planTier === "agency";
}

/**
 * Calcula hash SHA-256 local da chave (para nunca guardar a chave bruta em texto puro).
 */
async function sha256Hex(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Incrementa o contador local de exportações bem-sucedidas.
 * Retorna `shouldShowReviewPrompt = true` exatamente a partir da 3ª exportação
 * caso o usuário ainda não tenha dispensado o banner.
 */
export async function recordSuccessfulExport() {
  const current = await getLocalSettings();
  const nextCount = (current.exportCount || 0) + 1;
  await updateLocalSettings({ exportCount: nextCount });
  return {
    exportCount: nextCount,
    shouldShowReviewPrompt:
      nextCount >= REVIEW_PROMPT_EXPORT_THRESHOLD && !current.reviewPromptDismissed
  };
}

/**
 * Valida uma License Key somente quando o usuário clica explicitamente em "Activate Pro License".
 */
export async function activateLicenseKey(rawKey) {
  const key = (rawKey || "").trim();
  if (key.length < 10) {
    return {
      ok: false,
      message: "Please enter a valid license key from your purchase receipt email."
    };
  }

  // Modo stub/offline antes de conectar o checkout ao vivo da Payhip/Dodo
  if (LICENSE_CONFIG.provider === "stub") {
    return {
      ok: false,
      message:
        "Online license verification is not enabled yet in this local v0.1.0 build. Once checkout goes live on Payhip/Dodo, your purchase key will activate Solo Pro or Agency right here."
    };
  }

  // Adaptador pronto para Dodo Payments (License Keys API pública sem servidor)
  if (LICENSE_CONFIG.provider === "dodo") {
    try {
      const response = await fetch(LICENSE_CONFIG.dodoVerifyEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ license_key: key })
      });
      if (!response.ok) {
        return { ok: false, message: "License key could not be verified. Check your key and try again." };
      }
      const data = await response.json();
      if (!data.valid) {
        return { ok: false, message: "This license key is inactive or expired." };
      }
      const tier = String(data.product_name || "").toLowerCase().includes("agency")
        ? "agency"
        : "solo_pro";
      await updateLocalSettings({
        planTier: tier,
        licenseKeyHash: await sha256Hex(key),
        lastValidatedAt: Date.now()
      });
      return { ok: true, planTier: tier, message: "Pro license activated locally. Thank you for supporting PlainSOP!" };
    } catch (_err) {
      return { ok: false, message: "Network error while contacting the license provider. Try again when online." };
    }
  }

  return { ok: false, message: "Unsupported license provider configuration." };
}

/**
 * Remove a licença local e retorna ao plano gratuito.
 */
export async function deactivateLicense() {
  await updateLocalSettings({
    planTier: "free",
    licenseKeyHash: null,
    lastValidatedAt: null
  });
}
