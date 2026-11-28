import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-guard";
import {
  CertificateError,
  ensureStorageBucketExists,
  generateOrFetchAmbassadorCertificate,
  getCertificateConfig,
  saveCertificateConfig,
} from "@/lib/certificates";
import { getCertificateBucket } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { logAuditEvent } from "@/lib/audit";

const placementSchema = z.object({
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  fontSize: z.number().min(6).max(120),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  align: z.enum(["left", "center", "right"]),
});

const configUpdateSchema = z.object({
  name: placementSchema,
  certificateId: placementSchema.optional(),
  issueDate: placementSchema.optional(),
});

const regenerateSchema = z.object({
  ambassadorId: z.string().uuid(),
});

const MAX_TEMPLATE_SIZE = 10 * 1024 * 1024; // 10MB

function detectTemplateMimeType(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  ) {
    return "application/pdf";
  }
  return null;
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.errorResponse) return guard.errorResponse;

  const config = await getCertificateConfig();
  return NextResponse.json({ config });
}

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No certificate template file provided." }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_TEMPLATE_SIZE) {
    return NextResponse.json(
      { error: "Template file must be between 1 byte and 10 MB." },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detectedMime = detectTemplateMimeType(bytes);
  if (!detectedMime) {
    return NextResponse.json(
      { error: "Invalid file content. Only PNG, JPG/JPEG, and PDF templates are supported." },
      { status: 400 }
    );
  }

  const ext =
    detectedMime === "image/png" ? "png" : detectedMime === "image/jpeg" ? "jpg" : "pdf";
  const storagePath = `templates/certificate-template-${Date.now()}.${ext}`;
  const bucket = getCertificateBucket();

  try {
    await ensureStorageBucketExists();
    const supabase = getSupabaseAdmin();

    const { error: uploadErr } = await supabase.storage
      .from(bucket)
      .upload(storagePath, bytes, {
        contentType: detectedMime,
        upsert: true,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: `Storage upload failed: ${uploadErr.message}` },
        { status: 500 }
      );
    }

    const currentConfig = await getCertificateConfig();
    const updatedConfig = await saveCertificateConfig(
      {
        ...currentConfig,
        templatePath: storagePath,
        templateFileName: file.name,
        templateMimeType: detectedMime,
        uploadedAt: new Date().toISOString(),
      },
      guard.session.email
    );

    await logAuditEvent(guard.session.email, "certificate_template_uploaded", {
      fileName: file.name,
      mimeType: detectedMime,
      sizeBytes: file.size,
    });

    return NextResponse.json({ ok: true, config: updatedConfig });
  } catch (err) {
    if (err instanceof CertificateError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Template upload failed." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = configUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid placement values", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const current = await getCertificateConfig();
    const nextConfig = await saveCertificateConfig(
      {
        ...current,
        ...parsed.data,
      },
      guard.session.email
    );
    return NextResponse.json({ ok: true, config: nextConfig });
  } catch (err) {
    if (err instanceof CertificateError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to save placement." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = regenerateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid ambassadorId is required." }, { status: 400 });
  }

  try {
    const { certificate } = await generateOrFetchAmbassadorCertificate({
      ambassadorId: parsed.data.ambassadorId,
      actorId: guard.session.email,
      forceRegenerate: true,
    });
    return NextResponse.json({ ok: true, certificate });
  } catch (err) {
    if (err instanceof CertificateError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Certificate regeneration failed." }, { status: 500 });
  }
}
