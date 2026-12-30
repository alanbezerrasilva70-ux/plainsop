/**
 * docs/assets/site.js
 * ============================================================================
 * Interações leves do site estático do PlainSOP no GitHub Pages:
 *   1. Alternância Monthly / Annual na tabela de preços (index.html).
 *   2. Download instantâneo em `.md` dos 5 templates gratuitos (templates.html)
 *      usando Blob local no navegador (zero servidor, zero `innerHTML`).
 * ============================================================================
 */

(function initPlainSopSite() {
  // 1. Toggle Monthly vs Annual na landing page
  const monthlyBtn = document.getElementById("billingMonthlyBtn");
  const annualBtn = document.getElementById("billingAnnualBtn");
  const soloPriceAmount = document.getElementById("soloPriceAmount");
  const soloPricePeriod = document.getElementById("soloPricePeriod");
  const soloPriceNote = document.getElementById("soloPriceNote");

  if (monthlyBtn && annualBtn && soloPriceAmount && soloPricePeriod && soloPriceNote) {
    const setMode = (mode) => {
      if (mode === "annual") {
        annualBtn.classList.add("active");
        monthlyBtn.classList.remove("active");
        soloPriceAmount.textContent = "$69";
        soloPricePeriod.textContent = " / year";
        soloPriceNote.textContent = "Equivalent to $5.75/mo — save 36% vs monthly.";
      } else {
        monthlyBtn.classList.add("active");
        annualBtn.classList.remove("active");
        soloPriceAmount.textContent = "$9";
        soloPricePeriod.textContent = " / month";
        soloPriceNote.textContent = "Cancel anytime. Or switch to $69/yr to save 36%.";
      }
    };

    monthlyBtn.addEventListener("click", () => setMode("monthly"));
    annualBtn.addEventListener("click", () => setMode("annual"));
  }

  // 2. Download instantâneo dos 5 templates B2B em Markdown (.md) na página templates.html
  const SITE_TEMPLATES = {
    "client-onboarding": {
      filename: "new-client-onboarding-sop.md",
      content: `# New Client Onboarding SOP

**Category:** Operations & Agencies
**Privacy:** Offline-first checklist

## Step-by-Step Instructions

1. Create the dedicated client folder structure in your internal workspace and restrict access to assigned team members.
2. Verify the signed Master Services Agreement (MSA) and confirm billing contact details before provisioning tools.
3. Provision client accounts using role-based access control (RBAC) and require multi-factor authentication (MFA).
4. Blur all account IDs and personal emails on setup screenshots using irreversible canvas redaction before sharing.
5. Export the final onboarding guide to PDF or Markdown and send the kickoff handoff document to the client stakeholder.

---
*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*
`
    },
    "msp-handoff": {
      filename: "msp-help-desk-ticket-handoff.md",
      content: `# MSP Help Desk Ticket Handoff

**Category:** IT Support & MSP
**Privacy:** Offline-first checklist

## Step-by-Step Instructions

1. Confirm the affected user, device hostname, and ticket priority inside the PSA ticketing queue.
2. Capture the exact browser console or admin portal view showing the error state.
3. Apply irreversible pixel blur over user emails, IP addresses, and tenant IDs before attaching screenshots.
4. Document all troubleshooting steps already attempted so Tier-2 engineers do not repeat work.
5. Export the escalation guide in Markdown and paste directly into the internal ticket worklog.

---
*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*
`
    },
    "qa-bug-repro": {
      filename: "qa-bug-reproduction-steps.md",
      content: `# QA Bug Reproduction Steps

**Category:** Engineering & QA
**Privacy:** Offline-first checklist

## Step-by-Step Instructions

1. Record the exact URL path, browser version, and user role active before triggering the defect.
2. Click through the minimal sequence of inputs required to reproduce the unexpected behavior.
3. Highlight the failing UI element and note Expected Result vs. Actual Result in the step caption.
4. Redact any staging API keys, test customer emails, or session identifiers using canvas blur.
5. Export clean Markdown and attach it directly to the Jira, Linear, or GitHub issue.

---
*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*
`
    },
    "monthly-bookkeeping": {
      filename: "monthly-bookkeeping-close.md",
      content: `# Monthly Bookkeeping Close

**Category:** Finance & Admin
**Privacy:** Offline-first checklist

## Step-by-Step Instructions

1. Download monthly bank and credit card statements and confirm the opening balance matches the prior close.
2. Categorize recurring SaaS vendor charges and attach digital invoices for audit readiness.
3. Reconcile international payouts and verify currency conversion entries against bank deposits.
4. Blur sensitive account numbers and routing digits before exporting training screenshots for new hires.
5. Archive the signed close checklist as a standalone offline HTML or PDF record.

---
*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*
`
    },
    "saas-setup": {
      filename: "internal-saas-tool-setup.md",
      content: `# Internal SaaS Tool Setup

**Category:** IT & Operations
**Privacy:** Offline-first checklist

## Step-by-Step Instructions

1. Open the SaaS admin console and invite the new team member using their official work email.
2. Assign the minimum required permission role following the Principle of Least Privilege.
3. Configure single sign-on (SSO) or enforce authenticator-based 2FA on first login.
4. Verify default notification settings and shared team folders are visible to the user.
5. Export this setup guide to Notion or Confluence so future hires can self-serve cleanly.

---
*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*
`
    }
  };

  const downloadButtons = document.querySelectorAll("[data-template-download]");
  downloadButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-template-download");
      const item = SITE_TEMPLATES[key];
      if (!item) return;
      const blob = new Blob([item.content], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    });
  });
})();
