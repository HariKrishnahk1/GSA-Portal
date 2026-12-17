import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { fetchAllRows, getSupabaseAdmin } from "@/lib/supabase";
import { getAllSubmissions } from "@/lib/submissions-store";
import { logAuditEvent } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (guard.errorResponse) return guard.errorResponse;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") === "attendance" ? "attendance" : "ambassadors";

  const supabase = getSupabaseAdmin();
  const [ambassadors, completions, certificates, submissionRows] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from("ambassadors")
        .select("*")
        .eq("is_active", true)
        .order("full_name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("survey_completions")
        .select("*")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("certificates")
        .select("*")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    getAllSubmissions(),
  ]);

  const compMap = new Map<
    string,
    { preAt: string; preResp: string; postAt: string; postResp: string }
  >();
  for (const c of completions || []) {
    const entry = compMap.get(c.ambassador_id) || {
      preAt: "",
      preResp: "",
      postAt: "",
      postResp: "",
    };
    if (c.survey_type === "pre_survey" && c.status === "completed") {
      entry.preAt = c.submitted_at;
      entry.preResp = c.response_id;
    }
    if (c.survey_type === "post_survey" && c.status === "completed") {
      entry.postAt = c.submitted_at;
      entry.postResp = c.response_id;
    }
    compMap.set(c.ambassador_id, entry);
  }

  const subMap = new Map<string, { driveLink: string; geminiChatLink: string }>();
  for (const s of submissionRows) {
    subMap.set(s.ambassador_id, {
      driveLink: s.drive_link || "",
      geminiChatLink: s.gemini_chat_link || "",
    });
  }

  const certMap = new Map<string, { id: string; issuedAt: string }>();
  for (const cert of certificates || []) {
    certMap.set(cert.ambassador_id, {
      id: cert.certificate_id,
      issuedAt: cert.issued_at,
    });
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Google Student Ambassador Portal 2026";
  workbook.created = new Date();

  const sheetName = type === "attendance" ? "Survey Attendance Report" : "Ambassadors Report";
  const sheet = workbook.addWorksheet(sheetName);

  if (type === "attendance") {
    sheet.columns = [
      { header: "Full Name", key: "fullName", width: 26 },
      { header: "Email ID", key: "email", width: 32 },
      { header: "College Name", key: "college", width: 28 },
      { header: "Department", key: "department", width: 20 },
      { header: "Pre Survey Status", key: "preStatus", width: 18 },
      { header: "Pre Survey Submitted At", key: "preAt", width: 24 },
      { header: "Pre Response ID", key: "preResp", width: 28 },
      { header: "Drive Link", key: "driveLink", width: 42 },
      { header: "Gemini Chat", key: "geminiChat", width: 42 },
      { header: "Post Survey Status", key: "postStatus", width: 18 },
      { header: "Post Survey Submitted At", key: "postAt", width: 24 },
      { header: "Post Response ID", key: "postResp", width: 28 },
      { header: "Certificate Status", key: "certStatus", width: 20 },
      { header: "Certificate ID", key: "certId", width: 22 },
    ];
  } else {
    sheet.columns = [
      { header: "Full Name", key: "fullName", width: 26 },
      { header: "Email ID", key: "email", width: 32 },
      { header: "Mobile Number", key: "mobile", width: 18 },
      { header: "College Name", key: "college", width: 28 },
      { header: "Department", key: "department", width: 20 },
      { header: "Pre Survey Status", key: "preStatus", width: 18 },
      { header: "Drive Link", key: "driveLink", width: 42 },
      { header: "Gemini Chat", key: "geminiChat", width: 42 },
      { header: "Post Survey Status", key: "postStatus", width: 18 },
      { header: "Certificate Status", key: "certStatus", width: 20 },
      { header: "Certificate ID", key: "certId", width: 22 },
    ];
  }

  sheet.getRow(1).font = { bold: true };

  for (const amb of ambassadors || []) {
    const comp = compMap.get(amb.id);
    const sub = subMap.get(amb.id);
    const cert = certMap.get(amb.id);
    const preDone = Boolean(comp?.preAt);
    const postDone = Boolean(comp?.postAt);
    const eligible = preDone && postDone;

    sheet.addRow({
      fullName: amb.full_name,
      email: amb.email,
      mobile: amb.mobile_number,
      college: amb.college_name,
      department: amb.department,
      preStatus: preDone ? "Completed" : "Pending",
      preAt: comp?.preAt || "",
      preResp: comp?.preResp || "",
      driveLink: sub?.driveLink || "",
      geminiChat: sub?.geminiChatLink || "",
      postStatus: postDone ? "Completed" : "Pending",
      postAt: comp?.postAt || "",
      postResp: comp?.postResp || "",
      certStatus: cert ? "Issued" : eligible ? "Unlocked" : "Locked",
      certId: cert?.id || "",
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  await logAuditEvent(guard.session.email, "admin_export_excel", { type });

  const fileName =
    type === "attendance"
      ? `gsa-2026-attendance-${new Date().toISOString().slice(0, 10)}.xlsx`
      : `gsa-2026-ambassadors-${new Date().toISOString().slice(0, 10)}.xlsx`;

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
