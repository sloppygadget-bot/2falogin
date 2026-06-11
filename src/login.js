import fs from "node:fs";
import { chromium } from "playwright";
import { resolveCredentials } from "./credentials.js";
import { probePage } from "./probe.js";

const DEFAULT_WAIT_MS = 120000;

async function isVisible(page, selector) {
  if (!selector) return false;
  try {
    return await page.locator(selector).first().isVisible({ timeout: 2000 });
  } catch {
    return false;
  }
}

export async function isAuthenticated(page, site) {
  if (site.login?.successSelector) {
    return isVisible(page, site.login.successSelector);
  }

  return !(await isVisible(page, site.login?.passwordSelector || "input[type='password']"));
}

async function configuredSelectorsAreUsable(page, login) {
  if (!login?.usernameSelector || !login?.passwordSelector || !login?.submitSelector) {
    return null;
  }

  const [username, password, submit] = await Promise.all([
    isVisible(page, login.usernameSelector),
    isVisible(page, login.passwordSelector),
    isVisible(page, login.submitSelector)
  ]);

  if (!username || !password || !submit) {
    return null;
  }

  return {
    confidence: "configured",
    usernameSelector: login.usernameSelector,
    passwordSelector: login.passwordSelector,
    submitSelector: login.submitSelector,
    reasons: []
  };
}

export async function fillLoginForm(page, site, credentials, emit) {
  const configured = await configuredSelectorsAreUsable(page, site.login);
  const probe = configured || await probePage(page);

  emit({
    event: "login_probe_result",
    site: site.name,
    url: page.url(),
    confidence: probe.confidence,
    usernameSelector: probe.usernameSelector,
    passwordSelector: probe.passwordSelector,
    submitSelector: probe.submitSelector,
    reasons: probe.reasons || []
  });

  if (!probe.usernameSelector || !probe.passwordSelector || !probe.submitSelector || probe.confidence === "low") {
    const error = new Error("login form is ambiguous");
    error.code = "AMBIGUOUS_LOGIN";
    error.probe = probe;
    throw error;
  }

  await page.locator(probe.usernameSelector).first().fill(credentials.username);
  await page.locator(probe.passwordSelector).first().fill(credentials.password);
  emit({ event: "credentials_filled", site: site.name, fields: ["username", "password"] });
  await Promise.all([
    page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}),
    page.locator(probe.submitSelector).first().click()
  ]);
  emit({ event: "login_submitted", site: site.name, url: page.url() });
}

export async function launchSiteContext(site, { headless = true, debugPort } = {}) {
  fs.mkdirSync(site.profileDir, { recursive: true, mode: 0o700 });
  const args = [];
  if (debugPort) {
    args.push("--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${debugPort}`);
  }

  return chromium.launchPersistentContext(site.profileDir, {
    headless,
    args
  });
}

export async function ensureLoggedIn(site, { emit, headless = true, debugPort, waitMs = DEFAULT_WAIT_MS, credentialOptions = {} } = {}) {
  const context = await launchSiteContext(site, { headless, debugPort });
  const page = context.pages()[0] || await context.newPage();

  if (debugPort) {
    emit({
      event: "debug_port_ready",
      site: site.name,
      port: debugPort,
      instruction: `Use ssh -L ${debugPort}:127.0.0.1:${debugPort} <host>, then open http://127.0.0.1:${debugPort}`
    });
  }

  emit({ event: "page_opening", site: site.name, url: site.startUrl });
  await page.goto(site.startUrl, { waitUntil: "domcontentloaded" });
  emit({ event: "page_opened", site: site.name, url: page.url() });

  if (await isAuthenticated(page, site)) {
    emit({ event: "authenticated", site: site.name, url: page.url(), reusedSession: true });
    return { context, page, authenticated: true, reusedSession: true };
  }

  emit({ event: "login_detected", site: site.name, url: page.url() });
  const credentials = await resolveCredentials({ site, options: credentialOptions });
  emit({ event: "credentials_loaded", site: site.name, source: credentials.source });
  await fillLoginForm(page, site, credentials, emit);

  emit({
    event: "manual_2fa_wait",
    site: site.name,
    timeoutMs: waitMs,
    instruction: "Approve phone 2FA or complete the challenge in a tunneled browser if your SSO requires code entry."
  });

  try {
    await page.waitForFunction(
      (selector) => selector ? Boolean(document.querySelector(selector)) : !document.querySelector("input[type='password']"),
      site.login?.successSelector || null,
      { timeout: waitMs }
    );
  } catch {
    const error = new Error("authentication did not complete before timeout");
    error.code = "AUTH_PENDING";
    throw error;
  }

  emit({ event: "authenticated", site: site.name, url: page.url(), reusedSession: false });
  return { context, page, authenticated: true, reusedSession: false };
}
