#!/usr/bin/env node
import { chromium } from "playwright";
import { deleteSite, loadConfig, loadConfigForUpdate, getSite, resolveSitePath, saveConfig, upsertSite } from "./config.js";
import { createEmitter } from "./events.js";
import { ensureLoggedIn, isAuthenticated, launchSiteContext } from "./login.js";
import { probePage } from "./probe.js";
import { loadScraper } from "./scrapers.js";

const EXIT = {
  OK: 0,
  UNEXPECTED: 1,
  AUTH_REQUIRED: 2,
  AMBIGUOUS_LOGIN: 3,
  PASS_ERROR: 4,
  SCRAPER_FAILED: 5
};

function credentialOptionsFromFlags(flags) {
  return {
    username: flags.username,
    password: flags.password,
    passwordStdin: Boolean(flags["password-stdin"]),
    usernameEnv: flags["username-env"],
    passwordEnv: flags["password-env"]
  };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = { _: [] };

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith("--")) {
      flags._.push(token);
      continue;
    }

    const key = token.slice(2);
    const next = rest[i + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
      continue;
    }

    flags[key] = next;
    i += 1;
  }

  return { command, flags };
}

function usage() {
  return [
    "Usage:",
    "  twofa-login login --site <name> [--config sites.yaml] [--username <user>] [--password <pass>|--password-stdin]",
    "  twofa-login check --site <name> [--config sites.yaml]",
    "  twofa-login run --site <name> --target-url <url> [--scraper page-summary] [--output <path>] [--download-assets] [credential flags]",
    "  twofa-login probe --url <url> [--debug-port 9222]",
    "  twofa-login site list [--config sites.yaml]",
    "  twofa-login site show --site <name> [--config sites.yaml]",
    "  twofa-login site set --site <name> [site fields...] [--config sites.yaml]",
    "  twofa-login site delete --site <name> [--config sites.yaml]",
    "",
    "All normal output is JSON Lines."
  ].join("\n");
}

function loadSiteFromFlags(flags) {
  if (!flags.site) {
    throw new Error("--site is required");
  }

  const config = loadConfig(flags.config || "sites.yaml");
  const site = getSite(config, flags.site);
  site.profileDir = resolveSitePath(site, "profileDir");
  return site;
}

async function runLogin(flags, emit) {
  const site = loadSiteFromFlags(flags);
  const session = await ensureLoggedIn(site, {
    emit,
    headless: !flags.headed,
    debugPort: flags["debug-port"] ? Number(flags["debug-port"]) : undefined,
    waitMs: flags["wait-ms"] ? Number(flags["wait-ms"]) : undefined,
    credentialOptions: credentialOptionsFromFlags(flags)
  });
  await session.context.close();
}

async function runCheck(flags, emit) {
  const site = loadSiteFromFlags(flags);
  const context = await launchSiteContext(site, {
    headless: !flags.headed,
    debugPort: flags["debug-port"] ? Number(flags["debug-port"]) : undefined
  });
  const page = context.pages()[0] || await context.newPage();

  try {
    emit({ event: "page_opening", site: site.name, url: site.startUrl });
    await page.goto(site.startUrl, { waitUntil: "domcontentloaded" });
    if (await isAuthenticated(page, site)) {
      emit({ event: "authenticated", site: site.name, url: page.url(), reusedSession: true });
      return;
    }

    emit({ event: "not_authenticated", site: site.name, url: page.url() });
    process.exitCode = EXIT.AUTH_REQUIRED;
  } finally {
    await context.close();
  }
}

async function runScraper(flags, emit) {
  const site = loadSiteFromFlags(flags);
  const targetUrl = flags["target-url"] || site.startUrl;
  const scraperName = flags.scraper || site.scraper?.default || "page-summary";
  const scraperOptions = {
    output: flags.output,
    downloadAssets: Boolean(flags["download-assets"])
  };
  const session = await ensureLoggedIn(site, {
    emit,
    headless: !flags.headed,
    debugPort: flags["debug-port"] ? Number(flags["debug-port"]) : undefined,
    waitMs: flags["wait-ms"] ? Number(flags["wait-ms"]) : undefined,
    credentialOptions: credentialOptionsFromFlags(flags)
  });

  try {
    emit({ event: "scraper_started", site: site.name, scraper: scraperName, targetUrl });
    await session.page.goto(targetUrl, { waitUntil: "domcontentloaded" });
    if (!(await isAuthenticated(session.page, site))) {
      const error = new Error("target page is not authenticated");
      error.code = "AUTH_PENDING";
      throw error;
    }

    const scrape = await loadScraper(scraperName);
    const data = await scrape({ page: session.page, site, targetUrl, emit, options: scraperOptions });
    emit({ event: "scraper_result", site: site.name, scraper: scraperName, data });
  } finally {
    await session.context.close();
  }
}

async function runProbe(flags, emit) {
  if (!flags.url) {
    throw new Error("--url is required");
  }

  const args = [];
  if (flags["debug-port"]) {
    args.push("--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${Number(flags["debug-port"])}`);
  }

  const browser = await chromium.launch({ headless: !flags.headed, args });
  const page = await browser.newPage();
  try {
    emit({ event: "page_opening", url: flags.url });
    await page.goto(flags.url, { waitUntil: "domcontentloaded" });
    const probe = await probePage(page);
    emit({ event: "probe_result", url: page.url(), ...probe });
  } finally {
    await browser.close();
  }
}

function sitePatchFromFlags(flags) {
  return {
    startUrl: flags["start-url"],
    profileDir: flags["profile-dir"],
    usernameSelector: flags["username-selector"],
    passwordSelector: flags["password-selector"],
    submitSelector: flags["submit-selector"],
    successSelector: flags["success-selector"],
    defaultScraper: flags["default-scraper"]
  };
}

async function runSite(flags, emit) {
  const action = flags._[0];
  const configPath = flags.config || "sites.yaml";

  if (action === "list") {
    const config = loadConfigForUpdate(configPath);
    emit({ event: "site_list", config: config.path, sites: Object.keys(config.data.sites).sort() });
    return;
  }

  if (action === "show") {
    if (!flags.site) throw new Error("--site is required");
    const config = loadConfig(configPath);
    const site = getSite(config, flags.site);
    emit({ event: "site_show", config: config.path, site: flags.site, data: site });
    return;
  }

  if (action === "set") {
    if (!flags.site) throw new Error("--site is required");
    const config = loadConfigForUpdate(configPath);
    const data = upsertSite(config, flags.site, sitePatchFromFlags(flags));
    saveConfig(config);
    emit({ event: "site_saved", config: config.path, site: flags.site, data });
    return;
  }

  if (action === "delete") {
    if (!flags.site) throw new Error("--site is required");
    const config = loadConfigForUpdate(configPath);
    const deleted = deleteSite(config, flags.site);
    saveConfig(config);
    emit({ event: "site_deleted", config: config.path, site: flags.site, deleted });
    return;
  }

  throw new Error("site action must be one of: list, show, set, delete");
}

async function main() {
  const emit = createEmitter({ json: true });
  const { command, flags } = parseArgs(process.argv.slice(2));

  try {
    if (!command || command === "--help" || command === "-h" || flags.help) {
      process.stderr.write(`${usage()}\n`);
      return;
    }

    emit({ event: "command_started", command });
    if (command === "login") await runLogin(flags, emit);
    else if (command === "check") await runCheck(flags, emit);
    else if (command === "run") await runScraper(flags, emit);
    else if (command === "probe") await runProbe(flags, emit);
    else if (command === "site") await runSite(flags, emit);
    else throw new Error(`unknown command: ${command}`);
    emit({ event: "command_finished", command });
  } catch (error) {
    const code = error.code === "AMBIGUOUS_LOGIN"
      ? EXIT.AMBIGUOUS_LOGIN
      : error.name === "CredentialError"
        ? EXIT.PASS_ERROR
        : error.code === "AUTH_PENDING"
          ? EXIT.AUTH_REQUIRED
          : error.message?.includes("scraper")
            ? EXIT.SCRAPER_FAILED
            : EXIT.UNEXPECTED;

    emit({
      event: "error",
      command,
      code: error.code || error.name || "ERROR",
      message: error.message
    });
    process.exitCode = code;
  }
}

main();
