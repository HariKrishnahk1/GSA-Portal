export type UserRole = "admin" | "ambassador";

export type SurveyType = "pre_survey" | "post_survey";

export interface SessionPayload {
  role: UserRole;
  email: string;
  ambassadorId?: string;
  fullName?: string;
  iat: number;
  exp: number;
}

export interface AmbassadorRecord {
  id: string;
  email: string;
  full_name: string;
  mobile_number: string;
  college_name: string;
  department: string;
  is_active: boolean;
  last_synced_at: string;
  created_at: string;
  updated_at: string;
}

export interface SurveySettingRecord {
  id: string;
  survey_type: SurveyType;
  survey_url: string;
  is_unlocked: boolean;
  updated_at: string;
}

export interface SurveyCompletionRecord {
  id: string;
  ambassador_id: string;
  email: string;
  survey_type: SurveyType;
  status: "completed";
  response_id: string;
  submitted_at: string;
  created_at: string;
}

export interface CertificateRecord {
  id: string;
  ambassador_id: string;
  certificate_id: string;
  certificate_url: string;
  issued_at: string;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CertificateTextPlacement {
  xPercent: number;
  yPercent: number;
  fontSize: number;
  color: string;
  align: "left" | "center" | "right";
}

export interface CertificateConfig {
  templatePath: string | null;
  templateFileName: string | null;
  templateMimeType: string | null;
  uploadedAt: string | null;
  name: CertificateTextPlacement;
  certificateId: CertificateTextPlacement;
  issueDate: CertificateTextPlacement;
}

export interface ExcelSyncStats {
  lastSyncedAt: string | null;
  status: "success" | "failed" | "never";
  errorMessage?: string | null;
  totalRowsRead: number;
  importedCount: number;
  duplicateCount: number;
  invalidCount: number;
  duplicateEmails: string[];
  invalidRows: Array<{ row: number; reason: string; email?: string }>;
  sourceType?: string;
}
