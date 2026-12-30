/**
 * src/shared/license.js
 * ============================================================================
 * Gerenciamento de estado local (Plano Free / Solo Pro / Freelancer & Agency),
 * contagem de exportações (pedido discreto de review na 3ª exportação) e
 * validação real de License Keys via Payhip API v2 (sem servidor próprio!).
 *
 * REGRAS DE SEGURANÇA & PRIVACIDADE:
 *   1. Usuários do plano Free NUNCA geram requisições de rede — 100% offline.
 *   2. A chamada à Payhip (`https://payhip.com/api/v2/license/verify`) só ocorre
 *      quando o usuário cola sua chave e clica explicitamente em "Activate Pro License".
 *   3. As chaves abaixo (`prod_sk_...`) são Product Secret Keys oficiais da Payhip,
 *      criadas exclusivamente para validação de licenças no lado do cliente (não dão
 *      acesso à conta, vendas ou reembolsos — nunca use a API Key mestra da conta!).
 * ============================================================================
 */

import { storageGet, storageSet, ensureOriginPermission } from "./api.js";

export const FREE_STEP_LIMIT = 12;
export const REVIEW_PROMPT_EXPORT_THRESHOLD = 3;

/**
 * Links reais de checkout na Payhip (pagamento único em USD, sem mensalidade).
 */
export const CHECKOUT_URLS = {
  soloPro: "https://payhip.com/b/z8Gob",
  agency: "https://payhip.com/b/gLuYy",
  // Aliases mantidos por compatibilidade com referências anteriores
  soloMonthly: "https://payhip.com/b/z8Gob",
  soloAnnual: "https://payhip.com/b/z8Gob",
  agencyMonthly: "https://payhip.com/b/gLuYy"
};

/**
 * Configuração do provedor de validação de licença:
 *   - "payhip": validação direta via Payhip API v2 (`product-secret-key` por produto).
 *   - "dodo": adaptador pronto caso migre futuramente para Dodo Payments MoR.
 *   - "stub": modo offline de desenvolvimento.
 */
export const LICENSE_CONFIG = {
  provider: "payhip",
  payhipOrigin: "https://payhip.com/*",
  payhipVerifyEndpoint: "https://payhip.com/api/v2/license/verify",
  payhipProducts: [
    {
      tier: "agency",
      label: "Freelancer & Agency",
      productSecretKey: "prod_sk_gLuYy_b784f939f3719d3a17778a3b0e2ca42f59d43b56"
    },
    {
      tier: "solo_pro",
      label: "Solo Pro",
      productSecretKey: "prod_sk_z8Gob_213d78a6a4fe61ea570a0b34b431281358f306c3"
    }
  ],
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
 * Consulta a API v2 da Payhip para verificar se `licenseKey` pertence a um produto específico.
 * Nota oficial da Payhip: chaves inexistentes/de outro produto retornam corpo vazio (`""`).
 */
async function verifyPayhipProduct(licenseKey, productSecretKey) {
  const url = `${LICENSE_CONFIG.payhipVerifyEndpoint}?license_key=${encodeURIComponent(licenseKey)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "product-secret-key": productSecretKey
    }
  });

  if (!response.ok) {
    return { matched: false, enabled: false };
  }

  const rawText = await response.text();
  if (!rawText || !rawText.trim()) {
    return { matched: false, enabled: false };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch (_err) {
    return { matched: false, enabled: false };
  }

  const data = parsed && parsed.data ? parsed.data : null;
  if (!data || !data.license_key) {
    return { matched: false, enabled: false };
  }

  return {
    matched: true,
    enabled: Boolean(data.enabled)
  };
}

/**
 * Valida uma License Key somente quando o usuário clica explicitamente em "Activate Pro License".
 */
export async function activateLicenseKey(rawKey) {
  const key = (rawKey || "").trim();
  if (key.length < 8) {
    return {
      ok: false,
      message: "Please enter the valid license key from your Payhip receipt email."
    };
  }

  if (LICENSE_CONFIG.provider === "payhip") {
    // Solicita permissão somente para `https://payhip.com/*` durante o clique do usuário
    const granted = await ensureOriginPermission(LICENSE_CONFIG.payhipOrigin);
    if (!granted) {
      return {
        ok: false,
        message:
          "Permission to contact payhip.com is required once to verify your license key. PlainSOP never sends screenshots or browsing data."
      };
    }

    try {
      let foundDisabled = false;
      for (const product of LICENSE_CONFIG.payhipProducts) {
        const result = await verifyPayhipProduct(key, product.productSecretKey);
        if (result.matched && result.enabled) {
          await updateLocalSettings({
            planTier: product.tier,
            licenseKeyHash: await sha256Hex(key),
            lastValidatedAt: Date.now()
          });
          return {
            ok: true,
            planTier: product.tier,
            message: `${product.label} license activated locally. Thank you for supporting PlainSOP!`
          };
        }
        if (result.matched && !result.enabled) {
          foundDisabled = true;
        }
      }

      if (foundDisabled) {
        return {
          ok: false,
          message: "This license key has been disabled or refunded. Contact plainsop@outlook.com for help."
        };
      }

      return {
        ok: false,
        message: "License key not found. Double-check the key in your Payhip purchase email and try again."
      };
    } catch (_err) {
      return {
        ok: false,
        message: "Network error while contacting Payhip to verify your key. Check your connection and try again."
      };
    }
  }

  // Adaptador pronto para Dodo Payments (caso migre para MoR no futuro)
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
