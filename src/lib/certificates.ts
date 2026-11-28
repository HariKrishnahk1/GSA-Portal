import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getCertificateBucket } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { logAuditEvent } from "@/lib/audit";
import type { CertificateConfig, CertificateRecord, CertificateTextPlacement } from "@/types";

const CERTIFICATE_CONFIG_KEY = "certificate_config";
const GOOGLE_SANS_BOLD_PATH = path.join(process.cwd(), "public", "fonts", "GoogleSans-Bold.ttf");

let cachedGoogleSansBoldBytes: Uint8Array | null = null;

function getGoogleSansBoldBytes(): Uint8Array | null {
  if (cachedGoogleSansBoldBytes) {
    return cachedGoogleSansBoldBytes;
  }
  try {
    if (fs.existsSync(GOOGLE_SANS_BOLD_PATH)) {
      cachedGoogleSansBoldBytes = new Uint8Array(fs.readFileSync(GOOGLE_SANS_BOLD_PATH));
      return cachedGoogleSansBoldBytes;
    }
  } catch {
    // Fall back to HelveticaBold if font file cannot be read
  }
  return null;
}

export const DEFAULT_CERTIFICATE_CONFIG: CertificateConfig = {
  templatePath: null,
  templateFileName: null,
  templateMimeType: null,
  uploadedAt: null,
  name: {
    xPercent: 50,
    yPercent: 48,
    fontSize: 32,
    color: "#202124",
    align: "center",
  },
  certificateId: {
    xPercent: 18,
    yPercent: 85,
    fontSize: 12,
    color: "#5f6368",
    align: "left",
  },
  issueDate: {
    xPercent: 82,
    yPercent: 85,
    fontSize: 12,
    color: "#5f6368",
    align: "right",
  },
};

export class CertificateError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "CertificateError";
    this.statusCode = statusCode;
  }
}

export async function getCertificateConfig(): Promise<CertificateConfig> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", CERTIFICATE_CONFIG_KEY)
    .maybeSingle();

  if (!data?.value) {
    return DEFAULT_CERTIFICATE_CONFIG;
  }

  const saved = data.value as Partial<CertificateConfig>;
  return {
    ...DEFAULT_CERTIFICATE_CONFIG,
    ...saved,
    name: { ...DEFAULT_CERTIFICATE_CONFIG.name, ...(saved.name || {}) },
    certificateId: {
      ...DEFAULT_CERTIFICATE_CONFIG.certificateId,
      ...(saved.certificateId || {}),
    },
    issueDate: { ...DEFAULT_CERTIFICATE_CONFIG.issueDate, ...(saved.issueDate || {}) },
  };
}

export async function saveCertificateConfig(
  config: CertificateConfig,
  actorId: string
): Promise<CertificateConfig> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key: CERTIFICATE_CONFIG_KEY, value: config }, { onConflict: "key" });

  if (error) {
    throw new CertificateError(`Failed to save certificate config: ${error.message}`, 500);
  }

  await logAuditEvent(actorId, "certificate_config_updated", {
    templateFileName: config.templateFileName,
  });
  return config;
}

export function generateUniqueCertificateId(): string {
  const code = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `GSA-2026-${code}`;
}

function parseHexColor(hex: string) {
  const clean = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return rgb(0.125, 0.129, 0.141); // #202124
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function drawAlignedText(params: {
  page: ReturnType<PDFDocument["getPage"]>;
  text: string;
  placement: CertificateTextPlacement;
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>;
}) {
  const { page, text, placement, font } = params;
  const { width, height } = page.getSize();
  const textWidth = font.widthOfTextAtSize(text, placement.fontSize);

  const anchorX = (placement.xPercent / 100) * width;
  let drawX = anchorX;
  if (placement.align === "center") {
    drawX = anchorX - textWidth / 2;
  } else if (placement.align === "right") {
    drawX = anchorX - textWidth;
  }

  // Clamp inside page bounds with small safety margin
  drawX = Math.max(12, Math.min(width - textWidth - 12, drawX));

  // yPercent is top-down (0 = top, 100 = bottom) to match CSS preview overlays
  const drawY = ((100 - placement.yPercent) / 100) * height - placement.fontSize * 0.35;

  page.drawText(text, {
    x: drawX,
    y: Math.max(12, Math.min(height - placement.fontSize - 12, drawY)),
    size: placement.fontSize,
    font,
    color: parseHexColor(placement.color),
  });
}

export async function renderPersonalizedCertificatePdf(params: {
  templateBytes: Uint8Array;
  mimeType: string;
  fullName: string;
  certificateId: string;
  issuedAt: string;
  config: CertificateConfig;
}): Promise<Uint8Array> {
  const { templateBytes, mimeType, fullName, certificateId, issuedAt, config } = params;

  let pdfDoc: PDFDocument;
  let page: ReturnType<PDFDocument["getPage"]>;

  if (mimeType === "application/pdf") {
    pdfDoc = await PDFDocument.load(templateBytes);
    const pages = pdfDoc.getPages();
    if (pages.length === 0) {
      throw new CertificateError("Uploaded PDF template has no pages.", 400);
    }
    page = pages[0];
  } else if (mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/jpg") {
    pdfDoc = await PDFDocument.create();
    const embeddedImage =
      mimeType === "image/png"
        ? await pdfDoc.embedPng(templateBytes)
        : await pdfDoc.embedJpg(templateBytes);
    const imgWidth = embeddedImage.width;
    const imgHeight = embeddedImage.height;
    // Scale cleanly to landscape A4-like PDF points while preserving exact aspect ratio
    const maxWidth = 842;
    const scale = maxWidth / imgWidth;
    const pageWidth = imgWidth * scale;
    const pageHeight = imgHeight * scale;
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    page.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
    });
  } else {
    throw new CertificateError(
      `Unsupported certificate template type: ${mimeType}. Use PNG, JPG/JPEG, or PDF.`,
      400
    );
  }

  const customFontBytes = getGoogleSansBoldBytes();
  let boldFont;
  if (customFontBytes) {
    pdfDoc.registerFontkit(fontkit);
    boldFont = await pdfDoc.embedFont(customFontBytes, { subset: true });
  } else {
    boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  }
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const formattedDate = new Date(issuedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  drawAlignedText({
    page,
    text: fullName,
    placement: config.name,
    font: boldFont,
  });

  drawAlignedText({
    page,
    text: `Certificate ID: ${certificateId}`,
    placement: config.certificateId,
    font: regularFont,
  });

  drawAlignedText({
    page,
    text: `Issued: ${formattedDate}`,
    placement: config.issueDate,
    font: regularFont,
  });

  return pdfDoc.save();
}

export async function ensureStorageBucketExists(): Promise<void> {
  const supabase = getSupabaseAdmin();
  const bucket = getCertificateBucket();
  const { data: buckets } = await supabase.storage.listBuckets();
  const exists = (buckets || []).some((b) => b.name === bucket);
  if (!exists) {
    const { error } = await supabase.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 15 * 1024 * 1024, // 15MB
    });
    if (error && !error.message.toLowerCase().includes("already exists")) {
      throw new CertificateError(`Failed to initialize storage bucket: ${error.message}`, 500);
    }
  }
}

export async function checkAmbassadorEligibility(ambassadorId: string): Promise<{
  eligible: boolean;
  preCompletedAt: string | null;
  postCompletedAt: string | null;
}> {
  const supabase = getSupabaseAdmin();
  const { data: completions, error } = await supabase
    .from("survey_completions")
    .select("survey_type, status, submitted_at")
    .eq("ambassador_id", ambassadorId);

  if (error) {
    throw new CertificateError(`Failed to verify survey status: ${error.message}`, 500);
  }

  const pre = (completions || []).find(
    (c) => c.survey_type === "pre_survey" && c.status === "completed"
  );
  const post = (completions || []).find(
    (c) => c.survey_type === "post_survey" && c.status === "completed"
  );

  return {
    eligible: Boolean(pre && post),
    preCompletedAt: pre?.submitted_at || null,
    postCompletedAt: post?.submitted_at || null,
  };
}

/**
 * Generates (or reuses) a personalized PDF certificate ONLY after backend verification
 * confirms both Pre Survey and Post Survey are completed.
 */
export async function generateOrFetchAmbassadorCertificate(params: {
  ambassadorId: string;
  actorId: string;
  forceRegenerate?: boolean;
}): Promise<{ pdfBytes: Uint8Array; certificate: CertificateRecord }> {
  const { ambassadorId, actorId, forceRegenerate = false } = params;
  const supabase = getSupabaseAdmin();
  const bucket = getCertificateBucket();

  const { data: ambassador, error: ambError } = await supabase
    .from("ambassadors")
    .select("*")
    .eq("id", ambassadorId)
    .maybeSingle();

  if (ambError || !ambassador || !ambassador.is_active) {
    throw new CertificateError("Active ambassador record not found.", 404);
  }

  const eligibility = await checkAmbassadorEligibility(ambassadorId);
  if (!eligibility.eligible) {
    throw new CertificateError(
      "Certificate is locked. Both Pre Survey and Post Survey must be verified as completed.",
      403
    );
  }

  const { data: existingCert } = await supabase
    .from("certificates")
    .select("*")
    .eq("ambassador_id", ambassadorId)
    .maybeSingle();

  // Reuse existing valid certificate unless admin explicitly requests regeneration
  if (existingCert && !forceRegenerate) {
    const { data: downloaded, error: dlError } = await supabase.storage
      .from(bucket)
      .download(existingCert.certificate_url);

    if (!dlError && downloaded) {
      const arrayBuf = await downloaded.arrayBuffer();
      return {
        pdfBytes: new Uint8Array(arrayBuf),
        certificate: existingCert as CertificateRecord,
      };
    }
  }

  const config = await getCertificateConfig();
  if (!config.templatePath || !config.templateMimeType) {
    throw new CertificateError(
      "Certificate template has not been uploaded by the administrator yet.",
      409
    );
  }

  await ensureStorageBucketExists();

  const { data: templateBlob, error: tplError } = await supabase.storage
    .from(bucket)
    .download(config.templatePath);

  if (tplError || !templateBlob) {
    throw new CertificateError(
      `Failed to load certificate template from storage: ${tplError?.message || "Missing file"}`,
      500
    );
  }

  const templateBytes = new Uint8Array(await templateBlob.arrayBuffer());
  const certificateId = existingCert?.certificate_id || generateUniqueCertificateId();
  const issuedAt = forceRegenerate || !existingCert ? new Date().toISOString() : existingCert.issued_at;

  const pdfBytes = await renderPersonalizedCertificatePdf({
    templateBytes,
    mimeType: config.templateMimeType,
    fullName: ambassador.full_name,
    certificateId,
    issuedAt,
    config,
  });

  const storagePath = `generated/${ambassadorId}/${certificateId}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(storagePath, pdfBytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadError) {
    throw new CertificateError(`Failed to store generated certificate: ${uploadError.message}`, 500);
  }

  const { data: savedCert, error: saveErr } = await supabase
    .from("certificates")
    .upsert(
      {
        ambassador_id: ambassadorId,
        certificate_id: certificateId,
        certificate_url: storagePath,
        issued_at: issuedAt,
      },
      { onConflict: "ambassador_id" }
    )
    .select("*")
    .single();

  if (saveErr || !savedCert) {
    throw new CertificateError(`Failed to save certificate metadata: ${saveErr?.message}`, 500);
  }

  await logAuditEvent(
    actorId,
    forceRegenerate ? "certificate_regenerated" : "certificate_generated",
    {
      ambassadorId,
      email: ambassador.email,
      certificateId,
    }
  );

  return {
    pdfBytes,
    certificate: savedCert as CertificateRecord,
  };
}
