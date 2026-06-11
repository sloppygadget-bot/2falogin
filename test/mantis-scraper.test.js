import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scrape } from "../scrapers/mantis.js";

test("mantis scraper writes markdown and metadata folder output", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mantis-scraper-"));
  const events = [];
  const page = {
    url: () => "https://mantis.example.test/view.php?id=123",
    evaluate: async () => ({
      url: "https://mantis.example.test/view.php?id=123",
      issueId: "123",
      title: "Login fails",
      metadata: {
        Status: "assigned",
        Priority: "high"
      },
      description: "Cannot log in after SSO redirect.",
      stepsToReproduce: "Open Mantis and sign in.",
      additionalInfo: "",
      notes: [{ index: 1, text: "First investigation note." }],
      attachments: [{ text: "error.png", href: "https://mantis.example.test/file_download.php?file_id=1" }]
    })
  };

  const result = await scrape({
    page,
    site: { name: "mantis" },
    targetUrl: "https://mantis.example.test/view.php?id=123",
    emit: (event) => events.push(event),
    options: { output: tmp, downloadAssets: false }
  });

  assert.equal(result.issueId, "123");
  assert.equal(result.attachmentCount, 1);
  assert.equal(result.assetCount, 0);

  const markdown = await fs.readFile(path.join(tmp, "ticket.md"), "utf8");
  assert.match(markdown, /# MANTIS-123: Login fails/);
  assert.match(markdown, /## Metadata/);
  assert.match(markdown, /Cannot log in after SSO redirect/);
  assert.match(markdown, /\[error.png\]\(https:\/\/mantis\.example\.test\/file_download\.php\?file_id=1\)/);

  const metadata = JSON.parse(await fs.readFile(path.join(tmp, "metadata.json"), "utf8"));
  assert.equal(metadata.ticket.metadata.Status, "assigned");
  assert.equal(events.at(-1).event, "mantis_export_finished");
});
