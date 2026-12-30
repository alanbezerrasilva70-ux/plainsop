/**
 * src/shared/exporters.js
 * ============================================================================
 * Motor de exportação 100% OFFLINE (Markdown, HTML autossuficiente e Print-to-PDF).
 *
 * Princípios de segurança e produto:
 *   1. Escapa rigorosamente qualquer caractere especial HTML para evitar XSS
 *      nos arquivos exportados.
 *   2. Usa apenas imagens já salvas no IndexedDB (que contêm os pixels reais
 *      sobrescritos pelo `<canvas>` quando o usuário aplicou tarja de privacidade).
 *   3. No plano Free, inclui o rodapé discreto PLG:
 *      "Documented privately offline with PlainSOP"
 *      Nos planos Solo Pro e Agency, o rodapé é removido automaticamente.
 * ============================================================================
 */

import { blobToDataUrl } from "./db.js";
import { isProPlan, isAgencyPlan } from "./license.js";

const PLG_SITE_URL = "https://alanbezerrasilva70-ux.github.io/plainsop/";

/**
 * Escapa caracteres especiais para inserção segura em documentos HTML exportados.
 */
function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Gera um nome de arquivo limpo (slug) a partir do título do guia.
 */
export function slugifyFilename(title) {
  const base = String(title || "plainsop-guide")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "plainsop-guide";
}

/**
 * Dispara o download local de um texto/arquivo usando Blob + URL temporária.
 */
export function triggerLocalDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

/**
 * Exporta o guia para Markdown limpo (pronto para colar em Notion, Confluence ou Jira).
 * Opção `embedImages`: quando true, inclui as imagens em Base64; por padrão mantém
 * Markdown ultra-limpo compatível com qualquer ferramenta de documentação.
 */
export async function buildMarkdownExport(guide, steps, settings, { embedImages = false } = {}) {
  const isPro = isProPlan(settings);
  const createdDate = new Date(guide.createdAt || Date.now()).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });

  const lines = [
    `# ${guide.title || "Untitled SOP Guide"}`,
    "",
    `> **Created:** ${createdDate} | **Steps:** ${steps.length} | **Privacy:** Processed 100% offline`,
    ""
  ];

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const num = i + 1;
    lines.push(`## Step ${num}: ${step.caption}`);
    lines.push("");
    if (embedImages && step.screenshotBlob) {
      const dataUrl = await blobToDataUrl(step.screenshotBlob);
      if (dataUrl) {
        lines.push(`![Step ${num} screenshot](${dataUrl})`);
        lines.push("");
      }
    }
  }

  if (!isPro) {
    lines.push("---");
    lines.push(`*Documented privately offline with [PlainSOP](${PLG_SITE_URL})*`);
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Exporta o guia como arquivo HTML autossuficiente (100% offline, zero CDN,
 * imagens PNG embutidas em Base64 e pronto para imprimir em PDF limpo).
 */
export async function buildStandaloneHtmlExport(guide, steps, settings) {
  const isPro = isProPlan(settings);
  const isAgency = isAgencyPlan(settings);
  const createdDate = new Date(guide.createdAt || Date.now()).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });

  const stepBlocks = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const num = i + 1;
    const dataUrl = step.screenshotBlob ? await blobToDataUrl(step.screenshotBlob) : null;
    const redactedBadge = step.isRedacted
      ? '<span class="pill-redacted">PII Redacted (Permanent Pixels)</span>'
      : "";
    const imageHtml = dataUrl
      ? `<figure class="shot"><img src="${dataUrl}" alt="Step ${num} screenshot" /></figure>`
      : "";

    stepBlocks.push(
      `<section class="step-card">
        <div class="step-head">
          <span class="step-num">${num}</span>
          <h2>${escapeHtml(step.caption)}</h2>
          ${redactedBadge}
        </div>
        ${imageHtml}
      </section>`
    );
  }

  const agencyHeader =
    isAgency && (settings.agencyBrandName || settings.agencyLogoDataUrl)
      ? `<div class="agency-bar">${
          settings.agencyLogoDataUrl
            ? `<img class="agency-logo" src="${settings.agencyLogoDataUrl}" alt="Company logo" />`
            : ""
        }<span>${escapeHtml(settings.agencyBrandName || "")}</span></div>`
      : "";

  const plgFooter = !isPro
    ? `<footer class="plg-footer">Documented privately offline with <a href="${PLG_SITE_URL}" target="_blank" rel="noopener noreferrer">PlainSOP</a></footer>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(guide.title || "PlainSOP Guide")}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #F8FAFC;
      color: #0F172A;
      line-height: 1.5;
    }
    .doc {
      max-width: 880px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 32px;
    }
    .agency-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding-bottom: 16px;
      margin-bottom: 16px;
      border-bottom: 1px solid #E2E8F0;
      font-weight: 700;
      color: #1E293B;
    }
    .agency-logo { max-height: 32px; width: auto; }
    header {
      border-bottom: 1px solid #E2E8F0;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    h1 { margin: 0 0 8px; font-size: 26px; }
    .meta { color: #475569; font-size: 13.5px; }
    .step-card {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 18px;
      margin-bottom: 20px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .step-head {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .step-num {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #1D4ED8;
      color: #FFFFFF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 13px;
      flex-shrink: 0;
    }
    h2 { margin: 0; font-size: 16px; flex: 1; }
    .pill-redacted {
      background: #FEF3C7;
      color: #B45309;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
    }
    .shot { margin: 0; }
    .shot img {
      width: 100%;
      height: auto;
      border-radius: 8px;
      border: 1px solid #CBD5E1;
      display: block;
    }
    .plg-footer {
      margin-top: 28px;
      padding-top: 16px;
      border-top: 1px solid #E2E8F0;
      text-align: center;
      font-size: 12.5px;
      color: #475569;
    }
    .plg-footer a { color: #1D4ED8; font-weight: 600; text-decoration: none; }
    @media print {
      @page { size: auto; margin: 0; }
      body {
        background: #FFFFFF;
        padding: 14mm;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .doc { border: none; padding: 0; max-width: 100%; }
      .step-card { border-color: #CBD5E1; }
    }
  </style>
</head>
<body>
  <article class="doc">
    ${agencyHeader}
    <header>
      <h1>${escapeHtml(guide.title || "Untitled SOP Guide")}</h1>
      <div class="meta">Created ${escapeHtml(createdDate)} · ${steps.length} step${steps.length === 1 ? "" : "s"} · Offline Private Export</div>
    </header>
    ${stepBlocks.join("\n")}
    ${plgFooter}
  </article>
</body>
</html>`;
}
