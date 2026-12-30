/**
 * src/onboarding.js
 * ============================================================================
 * Controla a galeria de 5 templates gratuitos (carregar no editor ou baixar `.md`),
 * links de checkout e ativação explícita de chave de licença.
 * Construção 100% segura via `createElement` + `textContent` (zero `innerHTML`).
 * ============================================================================
 */

import { openExtensionPage } from "./shared/api.js";
import { createGuide, addStep } from "./shared/db.js";
import {
  FREE_TEMPLATES,
  PRO_TEMPLATE_PREVIEWS,
  renderTemplateMarkdown
} from "./shared/templates.js";
import { triggerLocalDownload, slugifyFilename } from "./shared/exporters.js";
import {
  CHECKOUT_URLS,
  getLocalSettings,
  updateLocalSettings,
  activateLicenseKey,
  deactivateLicense,
  isProPlan,
  isAgencyPlan
} from "./shared/license.js";

const openEditorTopBtn = document.getElementById("openEditorTopBtn");
const freeTemplatesGrid = document.getElementById("freeTemplatesGrid");
const proTemplatesGrid = document.getElementById("proTemplatesGrid");
const soloCheckoutLink = document.getElementById("soloCheckoutLink");
const agencyCheckoutLink = document.getElementById("agencyCheckoutLink");
const currentPlanLabel = document.getElementById("currentPlanLabel");
const licenseInput = document.getElementById("licenseInput");
const activateBtn = document.getElementById("activateBtn");
const deactivateBtn = document.getElementById("deactivateBtn");
const licenseStatus = document.getElementById("licenseStatus");
const agencyBrandingBox = document.getElementById("agencyBrandingBox");
const agencyBrandInput = document.getElementById("agencyBrandInput");
const saveBrandBtn = document.getElementById("saveBrandBtn");

soloCheckoutLink.href = CHECKOUT_URLS.soloPro;
agencyCheckoutLink.href = CHECKOUT_URLS.agency;

async function loadTemplateIntoEditor(template) {
  const guide = await createGuide({
    title: template.title,
    templateType: template.id,
    isTemplate: true
  });

  for (const stepText of template.steps) {
    await addStep(guide.id, {
      actionType: "template",
      caption: stepText,
      screenshotBlob: null
    });
  }

  await openExtensionPage(`src/editor.html?guideId=${encodeURIComponent(guide.id)}`);
}

function renderTemplates() {
  for (const tpl of FREE_TEMPLATES) {
    const card = document.createElement("article");
    card.className = "card tpl-card";

    const top = document.createElement("div");

    const catBadge = document.createElement("span");
    catBadge.className = "badge badge-offline";
    catBadge.textContent = tpl.category;

    const title = document.createElement("h3");
    title.textContent = tpl.title;

    const summary = document.createElement("p");
    summary.textContent = tpl.summary;

    top.appendChild(catBadge);
    top.appendChild(title);
    top.appendChild(summary);

    const actions = document.createElement("div");
    actions.className = "tpl-actions";

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "btn btn-primary";
    loadBtn.textContent = "Load in Editor";
    loadBtn.addEventListener("click", () => {
      loadBtn.disabled = true;
      loadTemplateIntoEditor(tpl).finally(() => {
        loadBtn.disabled = false;
      });
    });

    const dlBtn = document.createElement("button");
    dlBtn.type = "button";
    dlBtn.className = "btn btn-secondary";
    dlBtn.textContent = "Download .md";
    dlBtn.addEventListener("click", () => {
      const md = renderTemplateMarkdown(tpl);
      triggerLocalDownload(md, `${slugifyFilename(tpl.title)}.md`, "text/markdown;charset=utf-8");
    });

    actions.appendChild(loadBtn);
    actions.appendChild(dlBtn);

    card.appendChild(top);
    card.appendChild(actions);
    freeTemplatesGrid.appendChild(card);
  }

  for (const proTpl of PRO_TEMPLATE_PREVIEWS) {
    const card = document.createElement("article");
    card.className = "card tpl-card";

    const top = document.createElement("div");

    const badge = document.createElement("span");
    badge.className = "badge badge-warning";
    badge.textContent = proTpl.category;

    const title = document.createElement("h3");
    title.textContent = proTpl.title;

    const summary = document.createElement("p");
    summary.textContent = proTpl.summary;

    top.appendChild(badge);
    top.appendChild(title);
    top.appendChild(summary);

    const note = document.createElement("span");
    note.className = "badge badge-accent";
    note.textContent = "Included in Solo Pro & Agency";

    card.appendChild(top);
    card.appendChild(note);
    proTemplatesGrid.appendChild(card);
  }
}

async function refreshLicenseUi() {
  const settings = await getLocalSettings();
  if (settings.planTier === "agency") {
    currentPlanLabel.textContent = "Freelancer / Agency (Active)";
  } else if (settings.planTier === "solo_pro") {
    currentPlanLabel.textContent = "Solo Pro (Active)";
  } else {
    currentPlanLabel.textContent = "Free ($0)";
  }

  if (isProPlan(settings)) {
    deactivateBtn.classList.remove("hidden");
  } else {
    deactivateBtn.classList.add("hidden");
  }

  if (agencyBrandingBox && agencyBrandInput) {
    if (isAgencyPlan(settings)) {
      agencyBrandingBox.classList.remove("hidden");
      agencyBrandInput.value = settings.agencyBrandName || "";
    } else {
      agencyBrandingBox.classList.add("hidden");
    }
  }
}

if (saveBrandBtn && agencyBrandInput) {
  saveBrandBtn.addEventListener("click", async () => {
    await updateLocalSettings({ agencyBrandName: agencyBrandInput.value.trim() });
    licenseStatus.textContent = "Agency brand name saved locally for white-label exports.";
  });
}

activateBtn.addEventListener("click", async () => {
  activateBtn.disabled = true;
  licenseStatus.textContent = "Checking license key...";
  try {
    const result = await activateLicenseKey(licenseInput.value);
    licenseStatus.textContent = result.message;
    if (result.ok) {
      licenseInput.value = "";
      await refreshLicenseUi();
    }
  } finally {
    activateBtn.disabled = false;
  }
});

deactivateBtn.addEventListener("click", async () => {
  await deactivateLicense();
  licenseStatus.textContent = "License deactivated. Returned to Free plan.";
  await refreshLicenseUi();
});

openEditorTopBtn.addEventListener("click", async () => {
  await openExtensionPage("src/editor.html");
});

renderTemplates();
refreshLicenseUi();
