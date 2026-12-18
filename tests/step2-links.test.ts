import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isValidGeminiChatUrl,
  isValidLyriaChatUrl,
  verifyPublicGoogleDoc,
  verifyPublicGoogleDriveImage,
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

  it("blocks private/non-image Google Drive files and allows public Drive images", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response("", { status: 403 }));
    const priv = await verifyPublicGoogleDriveImage(
      "https://drive.google.com/file/d/1PrivateImageId123/view"
    );
    expect(priv.ok).toBe(false);
    expect(priv.error).toContain("Private/Restricted");

    fetchSpy.mockResolvedValueOnce(
      new Response("", {
        status: 200,
        headers: {
          "content-type": "audio/mpeg",
          "content-disposition": 'attachment; filename="song.mp3"',
        },
      })
    );
    const wrongType = await verifyPublicGoogleDriveImage(
      "https://drive.google.com/file/d/1WrongTypeAudio123/view"
    );
    expect(wrongType.ok).toBe(false);
    expect(wrongType.error).toContain("image file");

    fetchSpy
      .mockResolvedValueOnce(
        new Response("PNG", {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-disposition": 'attachment; filename="generated-art.png"',
          },
        })
      )
      .mockResolvedValueOnce(
        new Response("<html><title>generated-art.png - Google Drive</title></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      );

    const pub = await verifyPublicGoogleDriveImage(
      "https://drive.google.com/file/d/1PublicImageId123/view"
    );
    expect(pub.ok).toBe(true);
  });
});
