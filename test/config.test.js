import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deleteSite, loadConfigForUpdate, saveConfig, upsertSite } from "../src/config.js";

test("upsertSite creates and updates site config without dropping existing fields", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sites-config-"));
  const configPath = path.join(tmp, "sites.yaml");
  const config = loadConfigForUpdate(configPath);

  upsertSite(config, "mantis", {
    startUrl: "https://mantis.example.test",
    profileDir: ".profiles/mantis",
    successSelector: "a[href*='logout']",
    defaultScraper: "mantis"
  });
  saveConfig(config);

  const loaded = loadConfigForUpdate(configPath);
  upsertSite(loaded, "mantis", {
    successSelector: ".my-view-page"
  });

  assert.equal(loaded.data.sites.mantis.startUrl, "https://mantis.example.test");
  assert.equal(loaded.data.sites.mantis.login.successSelector, ".my-view-page");
  assert.equal(loaded.data.sites.mantis.scraper.default, "mantis");
});

test("deleteSite removes existing sites and reports missing sites", () => {
  const config = {
    data: {
      sites: {
        mantis: { startUrl: "https://mantis.example.test" }
      }
    }
  };

  assert.equal(deleteSite(config, "mantis"), true);
  assert.deepEqual(config.data.sites, {});
  assert.equal(deleteSite(config, "missing"), false);
});
