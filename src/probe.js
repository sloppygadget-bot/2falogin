const USERNAME_HINT = /(user|email|login|account|id)/i;
const PASSWORD_HINT = /(pass|pwd)/i;

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

export function analyzeLoginDom(fields) {
  const visible = fields.filter((field) => field.visible && !field.disabled && field.tag === "INPUT");
  const passwordCandidates = visible.filter((field) => field.type === "password");
  const textCandidates = visible.filter((field) => ["text", "email", "tel", "search", ""].includes(field.type));
  const submitCandidates = fields.filter((field) => field.visible && !field.disabled && (
    (field.tag === "BUTTON" && (!field.type || field.type === "submit" || field.role === "button")) ||
    (field.tag === "INPUT" && ["submit", "button"].includes(field.type))
  ));

  const password = passwordCandidates.length === 1 ? passwordCandidates[0] : null;
  const sameFormText = password ? textCandidates.filter((field) => field.formId && field.formId === password.formId) : [];
  const usernamePool = sameFormText.length ? sameFormText : textCandidates;
  const scored = usernamePool.map((field) => {
    const haystack = unique([field.name, field.id, field.autocomplete, field.placeholder, field.label, field.ariaLabel]).join(" ");
    let score = 0;
    if (field.autocomplete === "username" || field.autocomplete === "email") score += 4;
    if (USERNAME_HINT.test(haystack)) score += 3;
    if (field.type === "email") score += 2;
    if (PASSWORD_HINT.test(haystack)) score -= 4;
    return { field, score };
  }).sort((a, b) => b.score - a.score);

  const username = scored.length && scored[0].score >= 3 && (scored.length === 1 || scored[0].score > scored[1].score)
    ? scored[0].field
    : null;

  const sameFormSubmits = password?.formId
    ? submitCandidates.filter((field) => field.formId === password.formId)
    : submitCandidates;
  const submit = sameFormSubmits.length === 1 ? sameFormSubmits[0] : null;

  const confidence = username && password && submit ? "high" : "low";
  const reasons = [];
  if (!username) reasons.push("username field is ambiguous or missing");
  if (!password) reasons.push("password field is ambiguous or missing");
  if (!submit) reasons.push("submit control is ambiguous or missing");

  return {
    confidence,
    usernameSelector: username?.selector || null,
    passwordSelector: password?.selector || null,
    submitSelector: submit?.selector || null,
    reasons,
    candidates: {
      usernames: scored.slice(0, 5).map(({ field, score }) => ({ selector: field.selector, score })),
      passwords: passwordCandidates.map((field) => ({ selector: field.selector })),
      submits: sameFormSubmits.map((field) => ({ selector: field.selector }))
    }
  };
}

export async function probePage(page) {
  const fields = await page.evaluate(() => {
    const formIds = new WeakMap();
    let nextFormId = 1;

    function formIdFor(element) {
      if (!element.form) return null;
      if (!formIds.has(element.form)) {
        formIds.set(element.form, `form-${nextFormId++}`);
      }
      return formIds.get(element.form);
    }

    function isVisible(element) {
      const style = window.getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return style.visibility !== "hidden" && style.display !== "none" && box.width > 0 && box.height > 0;
    }

    function cssEscape(value) {
      return window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/"/g, '\\"');
    }

    function selectorFor(element) {
      if (element.id) return `#${cssEscape(element.id)}`;
      if (element.name) return `${element.tagName.toLowerCase()}[name="${cssEscape(element.name)}"]`;
      const type = element.getAttribute("type");
      if (type) return `${element.tagName.toLowerCase()}[type="${cssEscape(type)}"]`;
      return element.tagName.toLowerCase();
    }

    function labelFor(element) {
      if (element.id) {
        const explicit = document.querySelector(`label[for="${cssEscape(element.id)}"]`);
        if (explicit) return explicit.textContent?.trim() || "";
      }
      const wrapped = element.closest("label");
      return wrapped?.textContent?.trim() || "";
    }

    return [...document.querySelectorAll("input, button")].map((element) => ({
      tag: element.tagName,
      type: (element.getAttribute("type") || "").toLowerCase(),
      role: element.getAttribute("role") || "",
      name: element.getAttribute("name") || "",
      id: element.id || "",
      autocomplete: element.getAttribute("autocomplete") || "",
      placeholder: element.getAttribute("placeholder") || "",
      ariaLabel: element.getAttribute("aria-label") || "",
      label: labelFor(element),
      selector: selectorFor(element),
      disabled: Boolean(element.disabled),
      visible: isVisible(element),
      formId: formIdFor(element)
    }));
  });

  return analyzeLoginDom(fields);
}
