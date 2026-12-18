export interface PublicVerifyResult {
  ok: boolean;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 9000;
const MAX_REDIRECT_HOPS = 6;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".svg",
  ".heic",
  ".heif",
  ".avif",
]);

function isGoogleLoginUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host === "accounts.google.com" ||
      host.endsWith(".accounts.google.com") ||
      u.pathname.toLowerCase().includes("servicelogin")
    );
  } catch {
    return false;
  }
}

function looksLikePrivateHtml(snippet: string): boolean {
  const lower = snippet.toLowerCase();
  return (
    lower.includes("accounts.google.com/v3/signin") ||
    lower.includes("accounts.google.com/servicelogin") ||
    lower.includes("you need access") ||
    lower.includes("request access") ||
    lower.includes("ask the owner for access")
  );
}

/**
 * Validates that a URL is a valid Gemini chat / shared conversation link.
 */
export function isValidGeminiChatUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");

    const allowedHost =
      host === "share.gemini.google" ||
      host.endsWith(".gemini.google") ||
      host === "gemini.google.com" ||
      host.endsWith(".gemini.google.com") ||
      host === "g.co" ||
      host === "aistudio.google.com" ||
      host === "bard.google.com";

    if (!allowedHost) return false;
    if (!path || path === "" || path === "/app") return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates that a URL is a valid Lyria / Gemini music conversation share link.
 */
export function isValidLyriaChatUrl(rawUrl: string): boolean {
  if (isValidGeminiChatUrl(rawUrl)) {
    return true;
  }
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");

    const allowedLyriaHost =
      host === "labs.google" ||
      host.endsWith(".labs.google") ||
      host === "aitestkitchen.withgoogle.com" ||
      host === "deepmind.google" ||
      host.endsWith(".deepmind.google");

    return allowedLyriaHost && path.length > 1;
  } catch {
    return false;
  }
}

/**
 * Extracts a Google Docs document ID (or marks published-to-web docs).
 */
export function parseGoogleDocUrl(
  rawUrl: string
): { valid: true; docId: string; isPublished: boolean; checkUrl: string } | { valid: false; error: string } {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return {
      valid: false,
      error: "Please enter a valid Google Docs URL starting with https://docs.google.com/document/...",
    };
  }

  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "docs.google.com") {
    return {
      valid: false,
      error: "Google Docs link must start with https://docs.google.com/document/...",
    };
  }

  const path = u.pathname;
  if (path.includes("/spreadsheets/") || path.includes("/presentation/") || path.includes("/forms/")) {
    return {
      valid: false,
      error: "Please paste a Google Docs document link (/document/d/...), not a Sheet, Slide, or Form.",
    };
  }

  // Published to the web format: /document/d/e/<PUB_ID>/pub
  const pubMatch = path.match(/\/document\/d\/e\/([A-Za-z0-9_-]+)/);
  if (pubMatch) {
    return {
      valid: true,
      docId: pubMatch[1],
      isPublished: true,
      checkUrl: u.toString(),
    };
  }

  // Standard doc format: /document/d/<DOC_ID>/... or /document/u/0/d/<DOC_ID>/...
  const docMatch = path.match(/\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/);
  if (!docMatch) {
    return {
      valid: false,
      error:
        "Invalid Google Docs URL. Use the document link format: https://docs.google.com/document/d/<DOCUMENT_ID>/edit",
    };
  }

  const docId = docMatch[1];
  return {
    valid: true,
    docId,
    isPublished: false,
    checkUrl: `https://docs.google.com/document/d/${docId}/edit`,
  };
}

/**
 * Extracts a Google Drive file ID for a Drive-hosted file (rejecting folder links).
 */
export function parseGoogleDriveFileUrl(
  rawUrl: string,
  label = "Google Drive file"
): { valid: true; fileId: string } | { valid: false; error: string } {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return {
      valid: false,
      error: `Please enter a valid ${label} URL starting with https://drive.google.com/...`,
    };
  }

  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "drive.google.com") {
    return {
      valid: false,
      error: `${label} link must start with https://drive.google.com/...`,
    };
  }

  if (u.pathname.includes("/folders/")) {
    return {
      valid: false,
      error: `Please paste the direct link to the ${label} itself, not a Google Drive folder link.`,
    };
  }

  const fileMatch = u.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/);
  if (fileMatch) {
    return { valid: true, fileId: fileMatch[1] };
  }

  const queryId = u.searchParams.get("id");
  if (
    queryId &&
    /^[A-Za-z0-9_-]{10,}$/.test(queryId) &&
    (u.pathname.startsWith("/open") || u.pathname.startsWith("/uc"))
  ) {
    return { valid: true, fileId: queryId };
  }

  return {
    valid: false,
    error: `Invalid ${label} URL. Use the file share link format: https://drive.google.com/file/d/<FILE_ID>/view`,
  };
}

async function fetchFollowCheckingLogin(
  startUrl: string,
  extraHeaders?: Record<string, string>
): Promise<{
  status: number;
  finalUrl: string;
  headers: Headers;
  redirectedToLogin: boolean;
  readTextPrefix: (maxBytes?: number) => Promise<string>;
  cancel: () => Promise<void>;
}> {
  let currentUrl = startUrl;

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
    if (isGoogleLoginUrl(currentUrl)) {
      return {
        status: 401,
        finalUrl: currentUrl,
        headers: new Headers(),
        redirectedToLogin: true,
        readTextPrefix: async () => "",
        cancel: async () => {},
      };
    }

    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        "User-Agent": BROWSER_UA,
        ...extraHeaders,
      },
    });

    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {});
      const nextUrl = new URL(location, currentUrl).toString();
      if (isGoogleLoginUrl(nextUrl)) {
        return {
          status: res.status,
          finalUrl: nextUrl,
          headers: res.headers,
          redirectedToLogin: true,
          readTextPrefix: async () => "",
          cancel: async () => {},
        };
      }
      currentUrl = nextUrl;
      continue;
    }

    const redirectedToLogin = isGoogleLoginUrl(res.url || currentUrl);

    return {
      status: res.status,
      finalUrl: res.url || currentUrl,
      headers: res.headers,
      redirectedToLogin,
      readTextPrefix: async (maxBytes = 40000) => {
        if (!res.body) return "";
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        try {
          while (total < maxBytes) {
            const { value, done } = await reader.read();
            if (done || !value) break;
            chunks.push(value);
            total += value.byteLength;
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        return Buffer.concat(chunks).toString("utf8");
      },
      cancel: async () => {
        await res.body?.cancel().catch(() => {});
      },
    };
  }

  return {
    status: 508,
    finalUrl: currentUrl,
    headers: new Headers(),
    redirectedToLogin: false,
    readTextPrefix: async () => "",
    cancel: async () => {},
  };
}

/**
 * Verifies server-side that the Google Docs link is publicly accessible ("Anyone with the link")
 * and NOT private/restricted.
 */
export async function verifyPublicGoogleDoc(rawUrl: string): Promise<PublicVerifyResult> {
  const parsed = parseGoogleDocUrl(rawUrl);
  if (!parsed.valid) {
    return { ok: false, error: parsed.error };
  }

  try {
    const res = await fetchFollowCheckingLogin(parsed.checkUrl);
    if (res.redirectedToLogin || res.status === 401 || res.status === 403) {
      await res.cancel();
      return {
        ok: false,
        error:
          "Your Google Docs document is set to Private/Restricted. Open Share in Google Docs, change General access to 'Anyone with the link' (Viewer), and try again.",
      };
    }

    if (res.status === 404) {
      await res.cancel();
      return {
        ok: false,
        error: "Google Docs file was not found (404). Please check that the document link is valid.",
      };
    }

    if (res.status >= 400) {
      await res.cancel();
      return {
        ok: false,
        error: `Could not access the Google Docs link (HTTP ${res.status}). Make sure it is shared publicly as 'Anyone with the link'.`,
      };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html")) {
      const html = await res.readTextPrefix(48000);
      if (looksLikePrivateHtml(html)) {
        return {
          ok: false,
          error:
            "Your Google Docs document requires sign-in or access approval. Change Share settings to 'Anyone with the link' (Public) and try again.",
        };
      }
    } else {
      await res.cancel();
    }

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network check failed";
    return {
      ok: false,
      error: `Unable to verify Google Docs public access right now (${message}). Ensure the link is reachable and public.`,
    };
  }
}

function extractDispositionFilename(disposition: string | null): string | null {
  if (!disposition) return null;
  const starMatch = disposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
  if (starMatch) {
    try {
      return decodeURIComponent(starMatch[1].trim().replace(/^"|"$/g, ""));
    } catch {
      return starMatch[1].trim().replace(/^"|"$/g, "");
    }
  }
  const match = disposition.match(/filename="?([^";\r\n]+)"?/i);
  return match ? match[1].trim() : null;
}

function extractTitleFilename(html: string): string | null {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!titleMatch) return null;
  const cleaned = titleMatch[1].trim().replace(/\s*-\s*Google Drive\s*$/i, "").trim();
  return cleaned || null;
}

function getFileExtension(name: string): string | null {
  const match = name.trim().toLowerCase().match(/(\.[a-z0-9]{2,5})$/);
  return match ? match[1] : null;
}

function validateDriveFileKind(params: {
  kind: "image" | "mp3";
  contentType: string;
  filename: string | null;
}): string | null {
  const { kind, contentType, filename } = params;
  const ext = filename ? getFileExtension(filename) : null;

  if (kind === "mp3") {
    if (filename && !filename.toLowerCase().endsWith(".mp3")) {
      return `The Google Drive file must be an .mp3 audio file (detected "${filename}").`;
    }
    if (
      contentType.startsWith("image/") ||
      contentType.startsWith("video/") ||
      contentType.includes("application/pdf") ||
      contentType.includes("application/vnd.google-apps.")
    ) {
      return `The Google Drive link is not an .mp3 audio file (detected type: ${contentType.split(";")[0]}).`;
    }
    return null;
  }

  // kind === "image"
  if (filename && ext && !IMAGE_EXTENSIONS.has(ext)) {
    return `The Google Drive file must be an image file (.png, .jpg, .webp, etc., detected "${filename}").`;
  }
  if (
    contentType.startsWith("audio/") ||
    contentType.startsWith("video/") ||
    contentType.includes("application/pdf") ||
    contentType.includes("application/vnd.google-apps.")
  ) {
    return `The Google Drive link is not an image file (detected type: ${contentType.split(";")[0]}).`;
  }
  return null;
}

async function verifyPublicGoogleDriveFile(
  rawUrl: string,
  kind: "image" | "mp3"
): Promise<PublicVerifyResult> {
  const label = kind === "mp3" ? "Lyria .mp3 audio file" : "generated image file";
  const parsed = parseGoogleDriveFileUrl(rawUrl, label);
  if (!parsed.valid) {
    return { ok: false, error: parsed.error };
  }

  try {
    // 1. Check Google Drive download endpoint to verify public downloadability + expected file type
    const downloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(parsed.fileId)}`;
    const dlRes = await fetchFollowCheckingLogin(downloadUrl, { Range: "bytes=0-63" });

    if (dlRes.redirectedToLogin || dlRes.status === 401 || dlRes.status === 403) {
      await dlRes.cancel();
      return {
        ok: false,
        error: `Your ${label} in Google Drive is Private/Restricted. Right-click the file in Google Drive -> Share -> set General access to 'Anyone with the link', and try again.`,
      };
    }

    if (dlRes.status === 404) {
      await dlRes.cancel();
      return {
        ok: false,
        error: `Google Drive ${label} not found (404). Check the link and make sure the file is public.`,
      };
    }

    if (dlRes.status >= 400) {
      await dlRes.cancel();
      return {
        ok: false,
        error: `Google Drive ${label} is not publicly accessible (HTTP ${dlRes.status}). Set sharing to 'Anyone with the link'.`,
      };
    }

    const dlType = (dlRes.headers.get("content-type") || "").toLowerCase();
    const dlFilename = extractDispositionFilename(dlRes.headers.get("content-disposition"));

    const dlKindError = validateDriveFileKind({
      kind,
      contentType: dlType,
      filename: dlFilename,
    });
    if (dlKindError) {
      await dlRes.cancel();
      return { ok: false, error: dlKindError };
    }

    if (dlType.includes("text/html")) {
      const html = await dlRes.readTextPrefix(48000);
      if (looksLikePrivateHtml(html)) {
        return {
          ok: false,
          error: `Your ${label} requires sign-in or access permission. Change Share settings to 'Anyone with the link' (Public) and try again.`,
        };
      }
      const htmlFilename = extractTitleFilename(html);
      const htmlKindError = validateDriveFileKind({
        kind,
        contentType: dlType,
        filename: htmlFilename,
      });
      if (htmlKindError) {
        return { ok: false, error: htmlKindError };
      }
    } else {
      await dlRes.cancel();
    }

    // 2. Also verify the Drive /view page does not require sign-in or contradict the expected file type
    const viewUrl = `https://drive.google.com/file/d/${encodeURIComponent(parsed.fileId)}/view`;
    const viewRes = await fetchFollowCheckingLogin(viewUrl);

    if (viewRes.redirectedToLogin || viewRes.status === 401 || viewRes.status === 403) {
      await viewRes.cancel();
      return {
        ok: false,
        error: `Your ${label} in Google Drive is set to Private/Restricted. Change General access to 'Anyone with the link' and try again.`,
      };
    }

    const viewType = (viewRes.headers.get("content-type") || "").toLowerCase();
    if (viewType.includes("text/html")) {
      const viewHtml = await viewRes.readTextPrefix(48000);
      if (looksLikePrivateHtml(viewHtml)) {
        return {
          ok: false,
          error: `Your ${label} in Google Drive is Private/Restricted. Change General access to 'Anyone with the link' and try again.`,
        };
      }
      const viewFilename = extractTitleFilename(viewHtml);
      const viewKindError = validateDriveFileKind({
        kind,
        contentType: "",
        filename: viewFilename,
      });
      if (viewKindError) {
        return { ok: false, error: viewKindError };
      }
    } else {
      await viewRes.cancel();
    }

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network check failed";
    return {
      ok: false,
      error: `Unable to verify Google Drive ${label} public access right now (${message}). Ensure the file is shared publicly.`,
    };
  }
}

/**
 * Verifies server-side that the uploaded generated image in Google Drive is publicly accessible
 * ("Anyone with the link") and points to an image file.
 */
export async function verifyPublicGoogleDriveImage(rawUrl: string): Promise<PublicVerifyResult> {
  return verifyPublicGoogleDriveFile(rawUrl, "image");
}

/**
 * Verifies server-side that a Google Drive MP3 link is publicly accessible ("Anyone with the link")
 * and points to an .mp3 audio file (not a private file, folder, image, or doc).
 */
export async function verifyPublicGoogleDriveMp3(rawUrl: string): Promise<PublicVerifyResult> {
  return verifyPublicGoogleDriveFile(rawUrl, "mp3");
}
