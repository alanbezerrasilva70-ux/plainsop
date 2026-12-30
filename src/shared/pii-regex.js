/**
 * src/shared/pii-regex.js
 * ============================================================================
 * Detector determinístico 100% LOCAL de dados sensíveis (PII — Personally
 * Identifiable Information) usando apenas Expressões Regulares (Regex).
 *
 * Vantagem de privacidade e custo:
 *   - Nenhum texto ou print precisa ser enviado a uma API de IA na nuvem.
 *   - Roda em milissegundos no próprio navegador do usuário.
 *
 * Padrões detectados:
 *   - Endereços de e-mail
 *   - Números de telefone (EUA/internacional)
 *   - Sequências parecidas com cartão de crédito (13 a 19 dígitos)
 *   - Endereços IPv4
 *   - Padrão SSN americano (opcional, XXX-XX-XXXX)
 * ============================================================================
 */

export const PII_PATTERNS = [
  {
    type: "email",
    label: "Email address",
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
  },
  {
    type: "credit_card",
    label: "Card-like number",
    regex: /\b(?:\d[ -]*?){13,19}\b/g
  },
  {
    type: "ssn",
    label: "SSN-like ID",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g
  },
  {
    type: "phone",
    label: "Phone number",
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{4}\b/g
  },
  {
    type: "ipv4",
    label: "IPv4 address",
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g
  }
];

/**
 * Verifica se um texto contém pelo menos um padrão de PII.
 */
export function containsPii(text) {
  if (!text || typeof text !== "string") return false;
  return PII_PATTERNS.some((pattern) => {
    pattern.regex.lastIndex = 0;
    return pattern.regex.test(text);
  });
}

/**
 * Retorna a lista de ocorrências PII encontradas em uma string.
 */
export function findPiiMatches(text) {
  if (!text || typeof text !== "string") return [];
  const matches = [];

  for (const pattern of PII_PATTERNS) {
    pattern.regex.lastIndex = 0;
    let found;
    while ((found = pattern.regex.exec(text)) !== null) {
      matches.push({
        type: pattern.type,
        label: pattern.label,
        value: found[0],
        index: found.index
      });
    }
  }

  return matches;
}

/**
 * Substitui qualquer dado sensível encontrado em legendas/textos por rótulos seguros
 * (ex.: `[REDACTED EMAIL]`) antes da exportação.
 */
export function redactPiiInText(text) {
  if (!text || typeof text !== "string") return "";
  let clean = text;
  clean = clean.replace(PII_PATTERNS[0].regex, "[REDACTED EMAIL]");
  clean = clean.replace(PII_PATTERNS[1].regex, "[REDACTED CARD]");
  clean = clean.replace(PII_PATTERNS[2].regex, "[REDACTED ID]");
  clean = clean.replace(PII_PATTERNS[3].regex, "[REDACTED PHONE]");
  clean = clean.replace(PII_PATTERNS[4].regex, "[REDACTED IP]");
  return clean;
}
