/**
 * src/shared/templates.js
 * ============================================================================
 * Catálogo local de Templates B2B SOP (100% em US English):
 *   - 5 Templates gratuitos prontos para carregar direto no IndexedDB ou baixar em `.md`
 *   - Previews dos pacotes Pro / Agency para demonstrar valor de upgrade
 * ============================================================================
 */

export const FREE_TEMPLATES = [
  {
    id: "tpl_client_onboarding",
    title: "New Client Onboarding SOP",
    category: "Operations & Agencies",
    isPro: false,
    summary: "Standardized kickoff checklist for provisioning folders, billing, access, and welcome handoff.",
    steps: [
      "Create the dedicated client folder structure in your internal workspace and restrict access to assigned team members.",
      "Verify the signed Master Services Agreement (MSA) and confirm billing contact details before provisioning tools.",
      "Provision client accounts using role-based access control (RBAC) and require multi-factor authentication (MFA).",
      "Blur all account IDs and personal emails on setup screenshots before sharing the welcome guide.",
      "Export the final onboarding guide to PDF or Markdown and send the kickoff handoff link to the client stakeholder."
    ]
  },
  {
    id: "tpl_msp_handoff",
    title: "MSP Help Desk Ticket Handoff",
    category: "IT Support & MSP",
    isPro: false,
    summary: "Clean Tier-1 to Tier-2 escalation SOP with redacted logs, reproduction clicks, and verification steps.",
    steps: [
      "Confirm the affected user, device hostname, and ticket priority inside the PSA ticketing queue.",
      "Capture the exact browser console or admin portal settings showing the error state.",
      "Apply irreversible pixel blur over user emails, IP addresses, and tenant IDs before attaching screenshots.",
      "Document all troubleshooting steps already attempted so Tier-2 engineers do not repeat work.",
      "Export the escalation guide in Markdown and paste directly into the internal ticket worklog."
    ]
  },
  {
    id: "tpl_qa_bug_repro",
    title: "QA Bug Reproduction Steps",
    category: "Engineering & QA",
    isPro: false,
    summary: "Zero-ambiguity bug report template formatted for Jira, Linear, GitHub Issues, or Confluence.",
    steps: [
      "Record the exact URL path, browser version, and user role active before triggering the defect.",
      "Click through the minimal sequence of inputs required to reproduce the unexpected behavior.",
      "Highlight the failing UI element and note Expected Result vs. Actual Result in the step caption.",
      "Redact any staging API keys, test customer emails, or session identifiers using canvas blur.",
      "Export clean Markdown and attach it directly to the Jira or GitHub issue."
    ]
  },
  {
    id: "tpl_monthly_bookkeeping",
    title: "Monthly Bookkeeping Close",
    category: "Finance & Admin",
    isPro: false,
    summary: "Repeatable month-end reconciliation guide built for accounting clerks and remote finance teams.",
    steps: [
      "Download monthly bank and credit card statements and confirm the opening balance matches prior close.",
      "Categorize recurring SaaS vendor charges and attach digital invoices for audit readiness.",
      "Reconcile international payouts and verify currency conversion entries against bank deposits.",
      "Blur sensitive account numbers and routing digits before exporting training screenshots for new hires.",
      "Archive the signed close checklist as a standalone offline HTML or PDF record."
    ]
  },
  {
    id: "tpl_saas_setup",
    title: "Internal SaaS Tool Setup",
    category: "IT & Operations",
    isPro: false,
    summary: "Step-by-step playbook for onboarding new employees into core company web apps safely.",
    steps: [
      "Open the SaaS admin console and invite the new team member using their official work email.",
      "Assign the minimum required permission role following the Principle of Least Privilege.",
      "Configure single sign-on (SSO) or enforce authenticator-based 2FA on first login.",
      "Verify default notification settings and shared team folders are visible to the user.",
      "Export this setup guide to Notion or Confluence so future hires can self-serve cleanly."
    ]
  }
];

export const PRO_TEMPLATE_PREVIEWS = [
  {
    id: "tpl_pro_soc2",
    title: "SOC 2 / ISO 27001 Evidence Capture Pack",
    category: "Security & Compliance (Pro)",
    isPro: true,
    summary: "Audit-ready evidence workflows with automatic regex PII redaction and clean white-label PDF headers."
  },
  {
    id: "tpl_pro_agency_brander",
    title: "White-Label Client Delivery Playbook",
    category: "Freelancer / Agency",
    isPro: true,
    summary: "Branded client handoff SOPs with your custom company logo, zero PlainSOP footer, and local client profiles."
  },
  {
    id: "tpl_pro_offboarding",
    title: "Employee Offboarding & Access Revocation",
    category: "IT & HR Ops (Pro)",
    isPro: true,
    summary: "Zero-gap account revocation checklist covering email, SSO, password managers, and hardware recovery."
  }
];

/**
 * Gera o conteúdo Markdown completo de um template gratuito para download imediato.
 */
export function renderTemplateMarkdown(template) {
  const lines = [
    `# ${template.title}`,
    "",
    `**Category:** ${template.category}`,
    `**Overview:** ${template.summary}`,
    "",
    "## Step-by-Step Instructions",
    ""
  ];

  template.steps.forEach((stepText, index) => {
    lines.push(`${index + 1}. ${stepText}`);
  });

  lines.push("");
  lines.push("---");
  lines.push("*Documented privately offline with PlainSOP — https://alanbezerrasilva70-ux.github.io/plainsop/*");
  lines.push("");

  return lines.join("\n");
}
