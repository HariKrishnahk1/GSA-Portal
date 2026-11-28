import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import {
  CertificateError,
  generateOrFetchAmbassadorCertificate,
} from "@/lib/certificates";
import { isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  if (!session || session.role !== "ambassador" || !session.ambassadorId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  try {
    const { pdfBytes, certificate } = await generateOrFetchAmbassadorCertificate({
      ambassadorId: session.ambassadorId,
      actorId: session.email,
      forceRegenerate: false,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${certificate.certificate_id}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof CertificateError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Failed to generate certificate." },
      { status: 500 }
    );
  }
}
