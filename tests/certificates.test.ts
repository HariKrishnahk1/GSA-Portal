import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CERTIFICATE_CONFIG,
  generateUniqueCertificateId,
  renderPersonalizedCertificatePdf,
} from "@/lib/certificates";

describe("Certificate PDF generator", () => {
  it("has GoogleSans-Bold.ttf installed for certificate rendering", () => {
    const fontPath = path.join(process.cwd(), "public", "fonts", "GoogleSans-Bold.ttf");
    expect(fs.existsSync(fontPath)).toBe(true);
    expect(fs.statSync(fontPath).size).toBeGreaterThan(100_000);
  });

  it("generates unique GSA-2026 certificate IDs", () => {
    const id1 = generateUniqueCertificateId();
    const id2 = generateUniqueCertificateId();
    expect(id1).toMatch(/^GSA-2026-[0-9A-F]{8}$/);
    expect(id1).not.toBe(id2);
  });

  it("renders personalized PDF from a PDF template", async () => {
    const basePdf = await PDFDocument.create();
    basePdf.addPage([842, 595]);
    const templateBytes = await basePdf.save();

    const outputBytes = await renderPersonalizedCertificatePdf({
      templateBytes,
      mimeType: "application/pdf",
      fullName: "Harikrishnan D K",
      certificateId: "GSA-2026-ABCDEF12",
      issuedAt: "2026-11-28T10:00:00.000Z",
      config: DEFAULT_CERTIFICATE_CONFIG,
    });

    const parsedOut = await PDFDocument.load(outputBytes);
    expect(parsedOut.getPageCount()).toBe(1);
    expect(outputBytes.length).toBeGreaterThan(templateBytes.length);
  });
});
