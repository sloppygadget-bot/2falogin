import path from "node:path";
import { pathToFileURL } from "node:url";

export async function loadScraper(name, { cwd = process.cwd() } = {}) {
  const safeName = name || "page-summary";
  if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    throw new Error(`invalid scraper name: ${safeName}`);
  }

  const scraperPath = path.resolve(cwd, "scrapers", `${safeName}.js`);
  const mod = await import(pathToFileURL(scraperPath).href);
  if (typeof mod.scrape !== "function") {
    throw new Error(`scraper ${safeName} must export async function scrape(ctx)`);
  }

  return mod.scrape;
}
