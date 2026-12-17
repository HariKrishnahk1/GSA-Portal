import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isValidGeminiChatUrl,
  isValidLyriaChatUrl,
  verifyPublicGoogleDoc,
  verifyPublicGoogleDriveMp3,
} from "@/lib/step2-links";

describe("Step 2 URL validation & public file checks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates Gemini & Lyria conversation share URLs", () => {
    expect(isValidGeminiChatUrl("https://share.gemini.google/abc123")).toBe(true);
    expect(isValidGeminiChatUrl("https://gemini.google.com/share/xyz789")).toBe(true);
    expect(isValidGeminiChatUrl("https://gemini.google.com/app")).toBe(false);
    expect(isValidGeminiChatUrl("https://example.com/chat")).toBe(false);

    expect(isValidLyriaChatUrl("https://share.gemini.google/lyria123")).toBe(true);
    expect(isValidLyriaChatUrl("https://labs.google/fx/tools/music-fx/abc")).toBe(true);
    expect(isValidLyriaChatUrl("https://example.com/audio")).toBe(false);
  });

  it("blocks Google Sheets or Drive folder URLs when expecting Google Docs / Drive MP3", async () => {
    const sheetDoc = await verifyPublicGoogleDoc(
      "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit"
    );
    expect(sheetDoc.ok).toBe(false);

    const folderDrive = await verifyPublicGoogleDriveMp3(
      "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz"
    );
    expect(folderDrive.ok).toBe(false);
  });

  it("blocks private Google Docs and allows public Google Docs", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(
      new Response("", {
        status: 302,
        headers: { location: "https://accounts.google.com/ServiceLogin" },
      })
    );
    const priv = await verifyPublicGoogleDoc(
      "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit"
    );
    expect(priv.ok).toBe(false);
    expect(priv.error).toContain("Private");

    fetchSpy.mockResolvedValueOnce(
      new Response("<html><title>2027 Plan - Google Docs</title><body>Public doc</body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    );
    const pub = await verifyPublicGoogleDoc(
      "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit"
    );
    expect(pub.ok).toBe(true);
  });

  it("blocks non-MP3 files in Google Drive even when public", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(
      new Response("", {
        status: 200,
        headers: {
          "content-type": "image/png",
          "content-disposition": 'attachment; filename="poster.png"',
        },
      })
    );

    const res = await verifyPublicGoogleDriveMp3(
      "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view"
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain(".mp3");
  });
});
