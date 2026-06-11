import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

export function loadConfig(configPath = "sites.yaml", { cwd = process.cwd() } = {}) {
  const absolutePath = path.resolve(cwd, configPath);
  const raw = fs.readFileSync(absolutePath, "utf8");
  const parsed = YAML.parse(raw);

  if (!parsed || typeof parsed !== "object" || !parsed.sites || typeof parsed.sites !== "object") {
    throw new ConfigError("config must contain a top-level sites object");
  }

  return {
    path: absolutePath,
    sites: parsed.sites
  };
}

export function loadConfigForUpdate(configPath = "sites.yaml", { cwd = process.cwd() } = {}) {
  const absolutePath = path.resolve(cwd, configPath);
  if (!fs.existsSync(absolutePath)) {
    return {
      path: absolutePath,
      data: { sites: {} }
    };
  }

  const raw = fs.readFileSync(absolutePath, "utf8");
  const parsed = YAML.parse(raw) || {};
  if (!parsed.sites || typeof parsed.sites !== "object") {
    parsed.sites = {};
  }

  return {
    path: absolutePath,
    data: parsed
  };
}

export function saveConfig(config, { mode = 0o600 } = {}) {
  const yaml = YAML.stringify(config.data);
  fs.writeFileSync(config.path, yaml, { encoding: "utf8", mode });
}

export function getSite(config, siteName) {
  const site = config.sites?.[siteName];
  if (!site) {
    throw new ConfigError(`unknown site: ${siteName}`);
  }

  if (!site.startUrl) {
    throw new ConfigError(`site ${siteName} must define startUrl`);
  }

  if (!site.profileDir) {
    throw new ConfigError(`site ${siteName} must define profileDir`);
  }

  return {
    name: siteName,
    login: {},
    scraper: {},
    ...site
  };
}

export function resolveSitePath(site, fieldName, { cwd = process.cwd() } = {}) {
  const value = site[fieldName];
  if (!value) {
    return value;
  }

  return path.isAbsolute(value) ? value : path.resolve(cwd, value);
}

export function upsertSite(config, siteName, patch) {
  if (!siteName || !/^[a-zA-Z0-9._-]+$/.test(siteName)) {
    throw new ConfigError("site name must contain only letters, numbers, dots, underscores, and dashes");
  }

  const current = config.data.sites[siteName] || {};
  const next = {
    ...current,
    login: { ...(current.login || {}) },
    scraper: { ...(current.scraper || {}) }
  };

  if (patch.startUrl !== undefined) next.startUrl = patch.startUrl;
  if (patch.profileDir !== undefined) next.profileDir = patch.profileDir;
  if (patch.usernameSelector !== undefined) next.login.usernameSelector = patch.usernameSelector;
  if (patch.passwordSelector !== undefined) next.login.passwordSelector = patch.passwordSelector;
  if (patch.submitSelector !== undefined) next.login.submitSelector = patch.submitSelector;
  if (patch.successSelector !== undefined) next.login.successSelector = patch.successSelector;
  if (patch.defaultScraper !== undefined) next.scraper.default = patch.defaultScraper;

  if (!Object.keys(next.login).length) delete next.login;
  if (!Object.keys(next.scraper).length) delete next.scraper;

  config.data.sites[siteName] = next;
  return next;
}

export function deleteSite(config, siteName) {
  if (!Object.hasOwn(config.data.sites, siteName)) {
    return false;
  }

  delete config.data.sites[siteName];
  return true;
}
