export async function scrape({ page, targetUrl, emit }) {
  emit({ event: "page_summary_started", targetUrl });

  const title = await page.title();
  const data = await page.evaluate(() => {
    const visibleText = document.body?.innerText || "";
    const links = [...document.querySelectorAll("a[href]")]
      .slice(0, 50)
      .map((link) => ({
        text: link.textContent?.trim().replace(/\s+/g, " ").slice(0, 120) || "",
        href: link.href
      }))
      .filter((link) => link.text || link.href);

    return {
      text: visibleText.replace(/\s+/g, " ").trim().slice(0, 5000),
      links
    };
  });

  return {
    url: page.url(),
    requestedUrl: targetUrl,
    title,
    ...data
  };
}
