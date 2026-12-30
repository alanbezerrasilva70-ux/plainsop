/**
 * src/content-script.js
 * ============================================================================
 * Script clássico injetado SOB DEMANDA na aba ativa durante uma gravação
 * (via `scripting.executeScript`, sem precisar de permissão `<all_urls>`).
 *
 * O que este script faz:
 *   1. Captura cliques no evento `mousedown` (antes de links `<a href>` iniciarem
 *      navegação de página!) e alterações de campos/selects em `change`.
 *   2. Gera instruções determinísticas em inglês limpo a partir de atributos
 *      semânticos (`aria-label`, `innerText`, `placeholder`, `title`, `<label>`).
 *      NUNCA registra valores digitados em campos de senha (`type="password"`).
 *   3. Envia a mensagem `STEP_EVENT` de forma síncrona (sem atraso de
 *      `requestAnimationFrame`), garantindo que links que abrem outra página
 *      também gravem o print e a legenda antes de sair da página atual.
 *   4. Exibe um selo flutuante discreto com contador ao vivo (`REC · 1 step`,
 *      `2 steps`...) criado apenas com `createElement` + `textContent`.
 * ============================================================================
 */

(function initPlainSopRecorder() {
  const api = globalThis.browser ?? globalThis.chrome;

  if (globalThis.__plainSopController) {
    globalThis.__plainSopController.activate();
    return;
  }

  const PII_TESTS = [
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    /\b(?:\d[ -]*?){13,19}\b/,
    /\b\d{3}-\d{2}-\d{4}\b/,
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{4}\b/,
    /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/
  ];

  let active = false;
  let pillEl = null;
  let pillLabelEl = null;
  let localStepCount = 0;
  let lastEventAt = 0;

  function looksLikePii(text) {
    if (!text || text.length < 6) return false;
    return PII_TESTS.some((rx) => rx.test(text));
  }

  function cleanLabel(str) {
    return String(str || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 64);
  }

  function resolveElementLabel(el) {
    if (!el) return "element";

    const aria = el.getAttribute && el.getAttribute("aria-label");
    if (aria && cleanLabel(aria)) return cleanLabel(aria);

    const title = el.getAttribute && el.getAttribute("title");
    if (title && cleanLabel(title)) return cleanLabel(title);

    const placeholder = el.getAttribute && el.getAttribute("placeholder");
    if (placeholder && cleanLabel(placeholder)) return cleanLabel(placeholder);

    if (el.id && typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      const associated = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (associated && cleanLabel(associated.textContent)) {
        return cleanLabel(associated.textContent);
      }
    }

    const parentLabel = el.closest ? el.closest("label") : null;
    if (parentLabel && cleanLabel(parentLabel.textContent)) {
      return cleanLabel(parentLabel.textContent);
    }

    const alt = el.getAttribute && el.getAttribute("alt");
    if (alt && cleanLabel(alt)) return cleanLabel(alt);

    // Se clicou em um link contendo imagem (ex.: foto/brasão na Wikipédia), usa o alt da imagem
    const nestedImg = el.querySelector && el.querySelector("img[alt]");
    if (nestedImg) {
      const imgAlt = cleanLabel(nestedImg.getAttribute("alt"));
      if (imgAlt) return imgAlt;
    }

    const rawText = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    const tag = (el.tagName || "").toLowerCase();
    const isInteractive = ["button", "a", "input", "select", "textarea", "summary", "label"].includes(tag) ||
      (el.getAttribute && el.getAttribute("role") === "button");

    // Evita capturar o texto inteiro de contêineres grandes quando o usuário clica no fundo da página
    if (!isInteractive && (rawText.length > 90 || (el.children && el.children.length > 4))) {
      return "page area";
    }

    const text = cleanLabel(rawText);
    if (text) {
      return looksLikePii(text) ? "sensitive field" : text;
    }

    const nameAttr = el.getAttribute && el.getAttribute("name");
    if (nameAttr && cleanLabel(nameAttr)) return cleanLabel(nameAttr);

    if (tag === "a") return "link";
    if (tag === "img") return "image";
    return tag || "element";
  }

  function scanVisiblePiiBoxes() {
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const boxes = [];
    const seen = new Set();

    const addRect = (rect, kind) => {
      if (!rect || rect.width < 12 || rect.height < 8) return;
      if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) return;
      const x = Math.max(0, (rect.left - 4) / vw);
      const y = Math.max(0, (rect.top - 2) / vh);
      const w = Math.min(1 - x, (rect.width + 8) / vw);
      const h = Math.min(1 - y, (rect.height + 4) / vh);
      const key = `${Math.round(x * 100)}_${Math.round(y * 100)}_${Math.round(w * 100)}`;
      if (seen.has(key)) return;
      seen.add(key);
      boxes.push({ x, y, w, h, kind });
    };

    const inputs = document.querySelectorAll("input, textarea");
    for (const input of inputs) {
      if (boxes.length >= 25) break;
      const type = (input.type || "text").toLowerCase();
      if (type === "hidden") continue;
      if (type === "password" || looksLikePii(input.value || "")) {
        addRect(input.getBoundingClientRect(), type === "password" ? "password" : "pii_input");
      }
    }

    if (document.body) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      let inspected = 0;
      while ((node = walker.nextNode()) && boxes.length < 25 && inspected < 600) {
        inspected += 1;
        const text = (node.nodeValue || "").trim();
        if (!looksLikePii(text)) continue;
        const parent = node.parentElement;
        if (!parent || parent === pillEl || (pillEl && pillEl.contains(parent))) continue;
        const style = window.getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden") continue;
        addRect(parent.getBoundingClientRect(), "pii_text");
      }
    }

    return boxes;
  }

  function updatePillCounter(count) {
    localStepCount = count;
    if (pillLabelEl) {
      pillLabelEl.textContent =
        count > 0
          ? `PlainSOP REC · ${count} step${count === 1 ? "" : "s"}`
          : "PlainSOP Recording (Click page)";
    }
  }

  function showRecordingPill() {
    if (pillEl) {
      pillEl.style.display = "flex";
      updatePillCounter(localStepCount);
      return;
    }

    const container = document.createElement("div");
    container.id = "plainsop-recording-pill";
    container.setAttribute("data-plainsop-ui", "true");
    Object.assign(container.style, {
      position: "fixed",
      right: "16px",
      bottom: "16px",
      zIndex: "2147483647",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      padding: "8px 12px",
      borderRadius: "999px",
      background: "#0F172A",
      color: "#F8FAFC",
      border: "1px solid #334155",
      boxShadow: "0 6px 20px rgba(15, 23, 42, 0.35)",
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      fontSize: "12.5px",
      fontWeight: "600",
      pointerEvents: "auto"
    });

    const dot = document.createElement("span");
    Object.assign(dot.style, {
      width: "9px",
      height: "9px",
      borderRadius: "50%",
      background: "#EF4444",
      display: "inline-block"
    });

    const label = document.createElement("span");
    pillLabelEl = label;
    updatePillCounter(localStepCount);

    const stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.textContent = "Stop";
    Object.assign(stopBtn.style, {
      marginLeft: "4px",
      padding: "3px 10px",
      borderRadius: "999px",
      border: "none",
      background: "#B91C1C",
      color: "#FFFFFF",
      fontSize: "11.5px",
      fontWeight: "700",
      cursor: "pointer"
    });
    stopBtn.addEventListener("mousedown", (evt) => {
      evt.stopPropagation();
    });
    stopBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      api.runtime.sendMessage({ type: "STOP_RECORDING", openEditor: true });
    });

    container.appendChild(dot);
    container.appendChild(label);
    container.appendChild(stopBtn);
    document.documentElement.appendChild(container);
    pillEl = container;
  }

  function hideRecordingPill() {
    if (pillEl) {
      pillEl.remove();
      pillEl = null;
      pillLabelEl = null;
    }
  }

  /**
   * Envia o passo imediatamente ao background (sem esperar o próximo frame),
   * garantindo captura confiável mesmo quando o usuário clica em links que
   * navegam para outra página.
   */
  function dispatchStepNow(payload) {
    try {
      const maybePromise = api.runtime.sendMessage({ type: "STEP_EVENT", ...payload });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise
          .then((res) => {
            if (res && typeof res.stepCount === "number") {
              updatePillCounter(res.stepCount);
            }
          })
          .catch(() => {});
      }
    } catch (_err) {
      // Contexto de página descarregado; ignoramos silenciosamente.
    }
  }

  function onDocumentMouseDown(event) {
    if (!active) return;
    if (event.button !== 0) return;

    const target = event.target;
    if (pillEl && (target === pillEl || pillEl.contains(target))) return;

    // Ignora cliques em <option> (capturados no evento `change` do <select>)
    if (target && target.tagName && target.tagName.toLowerCase() === "option") return;

    const now = Date.now();
    if (now - lastEventAt < 350) return;
    lastEventAt = now;

    const interactive =
      (target && target.closest && target.closest("button, a, [role='button'], input, select, textarea, summary")) ||
      target;
    const tag = interactive && interactive.tagName ? interactive.tagName.toLowerCase() : "element";
    const label = resolveElementLabel(interactive);

    let caption = `Click "${label}"`;
    if (tag === "input" || tag === "textarea") {
      caption = `Select the "${label}" field`;
    } else if (tag === "a") {
      caption = `Open "${label}"`;
    }

    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;

    // Atualiza feedback visual instantâneo enquanto o background grava o PNG
    updatePillCounter(localStepCount + 1);

    dispatchStepNow({
      actionType: "click",
      caption,
      clickX: Math.max(0, Math.min(1, event.clientX / vw)),
      clickY: Math.max(0, Math.min(1, event.clientY / vh)),
      piiBoxes: scanVisiblePiiBoxes()
    });
  }

  function onDocumentChange(event) {
    if (!active) return;
    const target = event.target;
    if (!target || (pillEl && pillEl.contains(target))) return;

    const tag = (target.tagName || "").toLowerCase();
    const type = (target.type || "").toLowerCase();
    const label = resolveElementLabel(target);

    // Checkbox e radio já foram capturados no mousedown se ocorreram há menos de 400ms
    const now = Date.now();
    if ((type === "checkbox" || type === "radio") && now - lastEventAt < 400) return;
    lastEventAt = now;

    let caption;
    if (tag === "select") {
      const selected = target.options && target.options[target.selectedIndex];
      const optText = cleanLabel(selected ? selected.text : "");
      caption = optText ? `Select "${optText}" in "${label}"` : `Choose an option in "${label}"`;
    } else if (type === "checkbox" || type === "radio") {
      caption = target.checked ? `Check "${label}"` : `Uncheck "${label}"`;
    } else if (type === "password") {
      caption = `Enter your password in "${label}"`;
    } else {
      caption = `Enter value in "${label}"`;
    }

    const rect = target.getBoundingClientRect();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;

    updatePillCounter(localStepCount + 1);

    dispatchStepNow({
      actionType: "input",
      caption,
      clickX: Math.max(0, Math.min(1, (rect.left + rect.width / 2) / vw)),
      clickY: Math.max(0, Math.min(1, (rect.top + rect.height / 2) / vh)),
      piiBoxes: scanVisiblePiiBoxes()
    });
  }

  function activate(initialCount) {
    if (typeof initialCount === "number") {
      localStepCount = initialCount;
    }
    if (!active) {
      active = true;
      document.addEventListener("mousedown", onDocumentMouseDown, true);
      document.addEventListener("change", onDocumentChange, true);
    }
    showRecordingPill();
  }

  function deactivate() {
    active = false;
    document.removeEventListener("mousedown", onDocumentMouseDown, true);
    document.removeEventListener("change", onDocumentChange, true);
    hideRecordingPill();
  }

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;
    if (message.type === "PLAINSOP_ACTIVATE") {
      activate(message.stepCount);
      sendResponse({ ok: true });
    } else if (message.type === "PLAINSOP_DEACTIVATE") {
      deactivate();
      sendResponse({ ok: true });
    }
    return false;
  });

  globalThis.__plainSopController = { activate, deactivate };
  activate(0);
})();
