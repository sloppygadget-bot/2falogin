import fs from "node:fs/promises";
import path from "node:path";

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function markdownEscape(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

function safeFileName(value) {
  return cleanText(value).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "ticket";
}

function absolutize(baseUrl, href) {
  try {
    return new URL(href, baseUrl).href;
  } catch {
    return href;
  }
}

async function extractTicket(page) {
  return page.evaluate(() => {
    function text(node) {
      return (node?.innerText || node?.textContent || "").replace(/\s+/g, " ").trim();
    }

    function firstText(selectors) {
      for (const selector of selectors) {
        const node = document.querySelector(selector);
        const value = text(node);
        if (value) return value;
      }
      return "";
    }

    function tablePairs() {
      const pairs = [];
      for (const row of document.querySelectorAll("tr")) {
        const cells = [...row.children].filter((cell) => ["TH", "TD"].includes(cell.tagName));
        if (cells.length < 2) continue;

        for (let index = 0; index < cells.length - 1; index += 2) {
          const key = text(cells[index]).replace(/:$/, "");
          const value = text(cells[index + 1]);
          if (key && value && key.length <= 80) {
            pairs.push({ key, value });
          }
        }
      }
      return pairs;
    }

    function sectionAfterLabel(labelPatterns) {
      const rows = [...document.querySelectorAll("tr")];
      for (const row of rows) {
        const rowText = text(row);
        if (!labelPatterns.some((pattern) => pattern.test(rowText))) continue;

        const cells = [...row.children].filter((cell) => ["TH", "TD"].includes(cell.tagName));
        if (cells.length >= 2) {
          return text(cells[cells.length - 1]);
        }
      }
      return "";
    }

    const title = firstText([
      ".bug-summary",
      ".bug-header-data",
      "td.bug-summary",
      "td.category + td",
      "h1",
      "title"
    ]);

    const issueId =
      new URLSearchParams(window.location.search).get("id") ||
      firstText([".bug-id", "td.bug-id", "[headers='bug-id']"]).replace(/[^0-9]/g, "");

    const metadata = {};
    for (const { key, value } of tablePairs()) {
      if (!metadata[key]) metadata[key] = value;
    }

    const description = sectionAfterLabel([/^description\b/i, /\bdescription\b/i]) ||
      firstText([".bug-description", "td.bug-description", ".description"]);

    const stepsToReproduce = sectionAfterLabel([/steps to reproduce/i, /reproduc/i]) ||
      firstText([".bug-steps-to-reproduce", "td.bug-steps-to-reproduce"]);

    const additionalInfo = sectionAfterLabel([/additional information/i, /additional info/i]) ||
      firstText([".bug-additional-information", "td.bug-additional-information"]);

    const notes = [...document.querySelectorAll(".bugnote, tr.bugnote, .bugnote-note, td.bugnote-note")]
      .map((node, index) => ({ index: index + 1, text: text(node) }))
      .filter((note) => note.text);

    const attachments = [...document.querySelectorAll("a[href]")]
      .map((link) => ({
        text: text(link) || link.getAttribute("download") || link.href,
        href: link.href
      }))
      .filter((link) => /file_download|download|attachment|plugin_file/i.test(link.href));

    return {
      url: window.location.href,
      title,
      issueId,
      metadata,
      description,
      stepsToReproduce,
      additionalInfo,
      notes,
      attachments
    };
  });
}

function ticketMarkdown(ticket, assets) {
  const headingId = ticket.issueId ? `MANTIS-${ticket.issueId}` : "Mantis Ticket";
  const lines = [
    `# ${headingId}${ticket.title ? `: ${ticket.title}` : ""}`,
    "",
    `Source: ${ticket.url}`,
    ""
  ];

  const metadataEntries = Object.entries(ticket.metadata || {}).filter(([, value]) => value);
  if (metadataEntries.length) {
    lines.push("## Metadata", "");
    lines.push("| Field | Value |");
    lines.push("| --- | --- |");
    for (const [key, value] of metadataEntries) {
      lines.push(`| ${markdownEscape(key)} | ${markdownEscape(value)} |`);
    }
    lines.push("");
  }

  for (const [label, value] of [
    ["Description", ticket.description],
    ["Steps To Reproduce", ticket.stepsToReproduce],
    ["Additional Information", ticket.additionalInfo]
  ]) {
    if (value) {
      lines.push(`## ${label}`, "", value, "");
    }
  }

  if (ticket.notes?.length) {
    lines.push("## Notes", "");
    for (const note of ticket.notes) {
      lines.push(`### Note ${note.index}`, "", note.text, "");
    }
  }

  if (ticket.attachments?.length) {
    lines.push("## Attachments", "");
    for (const attachment of ticket.attachments) {
      const downloaded = assets.find((asset) => asset.url === attachment.href);
      const href = downloaded ? downloaded.relativePath : attachment.href;
      lines.push(`- [${attachment.text || href}](${href})`);
    }
    lines.push("");
  }

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;
}

async function downloadAttachment(page, attachment, outputDir, index) {
  const response = await page.context().request.get(attachment.href);
  if (!response.ok()) {
    return {
      url: attachment.href,
      ok: false,
      status: response.status()
    };
  }

  const parsedUrl = new URL(attachment.href);
  const urlName = path.basename(parsedUrl.pathname);
  const textName = safeFileName(attachment.text);
  const extension = path.extname(urlName) || path.extname(textName) || ".bin";
  const basename = safeFileName(path.basename(textName || urlName, extension));
  const fileName = `${String(index + 1).padStart(2, "0")}-${basename}${extension}`;
  const relativePath = `assets/${fileName}`;
  const filePath = path.join(outputDir, relativePath);
  await fs.writeFile(filePath, await response.body());

  return {
    url: attachment.href,
    ok: true,
    status: response.status(),
    relativePath
  };
}

export async function scrape({ page, site, targetUrl, emit, options = {} }) {
  const ticket = await extractTicket(page);
  const ticketId = ticket.issueId ? `MANTIS-${ticket.issueId}` : safeFileName(ticket.title || "mantis-ticket");
  const outputDir = path.resolve(options.output || path.join("out", ticketId));
  const assetsDir = path.join(outputDir, "assets");

  await fs.mkdir(outputDir, { recursive: true });
  emit({ event: "mantis_export_started", site: site.name, targetUrl, outputDir });

  const assets = [];
  if (options.downloadAssets && ticket.attachments?.length) {
    await fs.mkdir(assetsDir, { recursive: true });
    for (let index = 0; index < ticket.attachments.length; index += 1) {
      const attachment = {
        ...ticket.attachments[index],
        href: absolutize(page.url(), ticket.attachments[index].href)
      };
      const result = await downloadAttachment(page, attachment, outputDir, index);
      assets.push(result);
      emit({
        event: "mantis_asset_downloaded",
        site: site.name,
        url: attachment.href,
        ok: result.ok,
        status: result.status,
        path: result.relativePath
      });
    }
  }

  const normalizedTicket = {
    ...ticket,
    url: page.url(),
    attachments: ticket.attachments.map((attachment) => ({
      ...attachment,
      href: absolutize(page.url(), attachment.href)
    }))
  };

  const markdown = ticketMarkdown(normalizedTicket, assets.filter((asset) => asset.ok));
  const markdownPath = path.join(outputDir, "ticket.md");
  const metadataPath = path.join(outputDir, "metadata.json");

  await fs.writeFile(markdownPath, markdown, "utf8");
  await fs.writeFile(metadataPath, `${JSON.stringify({ ticket: normalizedTicket, assets }, null, 2)}\n`, "utf8");

  emit({ event: "mantis_export_finished", site: site.name, outputDir, markdownPath, metadataPath });

  return {
    outputDir,
    markdownPath,
    metadataPath,
    assetCount: assets.filter((asset) => asset.ok).length,
    attachmentCount: normalizedTicket.attachments.length,
    issueId: normalizedTicket.issueId,
    title: normalizedTicket.title
  };
}
