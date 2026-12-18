import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSyncExcel,
  mockSupabase,
  mockRecordWebhook,
  mockGetSurveySettings,
  mockCheckEligibility,
  mockSyncToSheet,
} = vi.hoisted(() => ({
  mockSyncExcel: vi.fn(),
  mockSupabase: {
    from: vi.fn(),
    storage: {
      from: () => ({
        remove: vi.fn().mockResolvedValue({ data: [{ name: "cert.pdf" }] }),
      }),
    },
  },
  mockRecordWebhook: vi.fn(),
  mockGetSurveySettings: vi.fn(),
  mockCheckEligibility: vi.fn(),
  mockSyncToSheet: vi.fn(),
}));

vi.mock("@/lib/excel", () => ({
  ExcelSyncError: class ExcelSyncError extends Error {},
  syncAmbassadorsFromExcel: mockSyncExcel,
  resetExcelMemoryCache: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseAdmin: () => mockSupabase,
}));

vi.mock("@/lib/audit", () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/surveys", () => ({
  recordVerifiedSurveySubmission: mockRecordWebhook,
  getSurveySettings: mockGetSurveySettings,
}));

vi.mock("@/lib/certificates", () => ({
  checkAmbassadorEligibility: mockCheckEligibility,
}));

vi.mock("@/lib/google-sheet-writer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google-sheet-writer")>();
  return {
    ...actual,
    isGoogleSheetWriteConfigured: vi.fn().mockResolvedValue(true),
    syncSubmissionToGoogleSheet: mockSyncToSheet,
  };
});

import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as webhookPost } from "@/app/api/webhooks/google-forms/route";
import { POST as tallySubmitPost } from "@/app/api/ambassador/survey-submitted/route";
import { POST as submissionsPost } from "@/app/api/ambassador/submissions/route";
import { PATCH as adminSurveysPatch } from "@/app/api/admin/surveys/route";
import { POST as adminResetPost } from "@/app/api/admin/reset/route";
import { createSessionToken } from "@/lib/auth";
import { cookies } from "next/headers";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

function makeScryptHash(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

describe("API routes security and business logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SESSION_SECRET = "0123456789abcdef0123456789abcdef";
    process.env.ADMIN_EMAIL = "harikrishnadk2007@gmail.com";
    process.env.ADMIN_PASSWORD_HASH = makeScryptHash("0221");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.GOOGLE_WEBHOOK_SECRET = "webhook-secret-xyz";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  });

  it("handles two-step admin login and rejects wrong admin password", async () => {
    const step1 = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "harikrishnadk2007@gmail.com" }),
      })
    );
    expect(step1.status).toBe(200);
    const step1Json = (await step1.json()) as { requiresPassword?: boolean };
    expect(step1Json.requiresPassword).toBe(true);

    const badPass = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "harikrishnadk2007@gmail.com", password: "9999" }),
      })
    );
    expect(badPass.status).toBe(401);
    expect((await badPass.json()).error).toBe("Invalid admin password");

    mockSupabase.from.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const goodPass = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "harikrishnadk2007@gmail.com", password: "0221" }),
      })
    );
    expect(goodPass.status).toBe(200);
    const goodJson = (await goodPass.json()) as { ok: boolean; role: string; redirectTo: string };
    expect(goodJson.ok).toBe(true);
    expect(goodJson.role).toBe("admin");
    expect(goodJson.redirectTo).toBe("/admin");
    expect(goodPass.headers.get("set-cookie")).toContain("gsa_session=");

    // Secondary admin email (dkharikrishna2007@gmail.com) also uses admin password flow
    const secStep1 = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "dkharikrishna2007@gmail.com" }),
      })
    );
    expect(secStep1.status).toBe(200);
    expect((await secStep1.json()).requiresPassword).toBe(true);

    const secGood = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "dkharikrishna2007@gmail.com", password: "0221" }),
      })
    );
    expect(secGood.status).toBe(200);
    expect((await secGood.json()).role).toBe("admin");
  });

  it("rejects unregistered ambassador emails and logs in registered Excel ambassadors", async () => {
    mockSyncExcel.mockResolvedValue({ status: "success", importedCount: 1 });

    mockSupabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    });

    const denied = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "stranger@example.com" }),
      })
    );
    expect(denied.status).toBe(403);
    expect((await denied.json()).error).toBe(
      "Access Denied! Your email ID is not registered in the Google Student Ambassador database."
    );

    mockSupabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: "22222222-2222-2222-2222-222222222222",
                email: "amb@college.edu",
                full_name: "Priya",
                college_name: "Anna University",
                department: "CSE",
                is_active: true,
              },
              error: null,
            }),
          }),
        }),
      }),
    });

    const allowed = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "  AMB@College.Edu " }),
      })
    );
    expect(allowed.status).toBe(200);
    const allowedJson = (await allowed.json()) as { role: string; redirectTo: string };
    expect(allowedJson.role).toBe("ambassador");
    expect(allowedJson.redirectTo).toBe("/dashboard");
  });

  it("blocks unrestricted login if Excel sync fails", async () => {
    const { ExcelSyncError } = await import("@/lib/excel");
    mockSyncExcel.mockRejectedValue(new ExcelSyncError("OneDrive auth required"));

    const resp = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "user@college.edu" }),
      })
    );
    expect(resp.status).toBe(503);
  });

  it("validates webhook secret and records verified Google Form submissions", async () => {
    const unauthorized = await webhookPost(
      new Request("http://localhost:3000/api/webhooks/google-forms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": "wrong-secret",
        },
        body: JSON.stringify({}),
      })
    );
    expect(unauthorized.status).toBe(401);

    mockRecordWebhook.mockResolvedValue({
      recorded: true,
      duplicate: false,
      ambassadorId: "22222222-2222-2222-2222-222222222222",
    });

    const valid = await webhookPost(
      new Request("http://localhost:3000/api/webhooks/google-forms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": "webhook-secret-xyz",
        },
        body: JSON.stringify({
          email: "amb@college.edu",
          surveyType: "pre_survey",
          responseId: "gsheet_1_row_2",
          submittedAt: "2026-11-28T08:00:00.000Z",
        }),
      })
    );
    expect(valid.status).toBe(200);
    const json = (await valid.json()) as { ok: boolean; recorded: boolean };
    expect(json.ok).toBe(true);
    expect(json.recorded).toBe(true);
  });

  it("records embedded Tally.FormSubmitted completion for authenticated ambassador and blocks locked post_survey", async () => {
    const token = createSessionToken({
      role: "ambassador",
      email: "amb@college.edu",
      ambassadorId: "22222222-2222-2222-2222-222222222222",
      fullName: "Priya",
    });

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: token }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);

    mockGetSurveySettings.mockResolvedValue({
      pre_survey: {
        survey_url: "https://producttrialsurvey.geministudentambassador.com/",
        is_unlocked: true,
      },
      post_survey: {
        survey_url: "https://producttrialfeedback.geministudentambassador.com/",
        is_unlocked: false,
      },
    });

    const lockedPost = await tallySubmitPost(
      new Request("http://localhost:3000/api/ambassador/survey-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "post_survey",
          submissionId: "sub_999",
          origin: "https://producttrialfeedback.geministudentambassador.com",
        }),
      })
    );
    expect(lockedPost.status).toBe(403);

    // Even if admin window is unlocked, post_survey is blocked until pre_survey is completed
    mockGetSurveySettings.mockResolvedValue({
      pre_survey: {
        survey_url: "https://producttrialsurvey.geministudentambassador.com/",
        is_unlocked: true,
      },
      post_survey: {
        survey_url: "https://producttrialfeedback.geministudentambassador.com/",
        is_unlocked: true,
      },
    });
    mockCheckEligibility.mockResolvedValue({
      eligible: false,
      preCompletedAt: null,
      postCompletedAt: null,
    });

    const preRequiredPost = await tallySubmitPost(
      new Request("http://localhost:3000/api/ambassador/survey-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "post_survey",
          submissionId: "sub_999",
          origin: "https://producttrialfeedback.geministudentambassador.com",
        }),
      })
    );
    expect(preRequiredPost.status).toBe(403);

    mockRecordWebhook.mockResolvedValue({
      recorded: true,
      duplicate: false,
      ambassadorId: "22222222-2222-2222-2222-222222222222",
    });
    mockCheckEligibility.mockResolvedValue({
      eligible: false,
      preCompletedAt: "2026-11-28T10:00:00.000Z",
      postCompletedAt: null,
    });

    const preOk = await tallySubmitPost(
      new Request("http://localhost:3000/api/ambassador/survey-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "pre_survey",
          submissionId: "sub_123",
          origin: "https://producttrialsurvey.geministudentambassador.com",
        }),
      })
    );
    expect(preOk.status).toBe(200);
    const preJson = (await preOk.json()) as { ok: boolean; recorded: boolean };
    expect(preJson.ok).toBe(true);
    expect(preJson.recorded).toBe(true);

    // Once pre_survey + all 5 Step 2 public links are completed, post_survey submission succeeds and unlocks certificate
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === "ambassador_submissions") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: "sub1",
                  ambassador_id: "33333333-3333-3333-3333-333333333333",
                  gemini_plan_2027_link: "https://share.gemini.google/plan2027",
                  generated_image_drive_link: "https://drive.google.com/file/d/1PublicImgId12345/view",
                  google_docs_public_link: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
                  lyria_chat_link: "https://share.gemini.google/lyriachat",
                  lyria_mp3_drive_link: "https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa/view",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    mockCheckEligibility
      .mockResolvedValueOnce({
        eligible: false,
        preCompletedAt: "2026-11-28T10:00:00.000Z",
        postCompletedAt: null,
      })
      .mockResolvedValueOnce({
        eligible: true,
        preCompletedAt: "2026-11-28T10:00:00.000Z",
        postCompletedAt: "2026-11-28T11:00:00.000Z",
      });

    const postOk = await tallySubmitPost(
      new Request("http://localhost:3000/api/ambassador/survey-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "post_survey",
          submissionId: "sub_456",
          origin: "https://producttrialfeedback.geministudentambassador.com",
        }),
      })
    );
    expect(postOk.status).toBe(200);
    expect((await postOk.json()).certificateUnlocked).toBe(true);
  });

  it("resets survey completions and certificates when admin changes a survey URL", async () => {
    const adminToken = createSessionToken({
      role: "admin",
      email: "harikrishnadk2007@gmail.com",
      fullName: "Administrator",
    });

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: adminToken }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);

    mockGetSurveySettings.mockResolvedValue({
      pre_survey: {
        survey_url: "https://producttrialsurvey.geministudentambassador.com/",
        is_unlocked: true,
      },
      post_survey: {
        survey_url: "https://producttrialfeedback.geministudentambassador.com/",
        is_unlocked: false,
      },
    });

    const deleteCompletionsEq = vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: [{ id: "c1" }, { id: "c2" }], error: null }),
    });
    const deleteCertsNot = vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: [{ id: "cert1" }], error: null }),
    });

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === "survey_settings") {
        return {
          update: () => ({
            eq: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    survey_type: "pre_survey",
                    survey_url: "https://example.com/new-pre-survey",
                    is_unlocked: true,
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "survey_completions") {
        return { delete: () => ({ eq: deleteCompletionsEq }) };
      }
      if (table === "certificates") {
        return { delete: () => ({ not: deleteCertsNot }) };
      }
      return {};
    });

    // 1. Same URL -> no reset
    const unchanged = await adminSurveysPatch(
      new Request("http://localhost:3000/api/admin/surveys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "pre_survey",
          surveyUrl: "https://producttrialsurvey.geministudentambassador.com/",
        }),
      })
    );
    expect(unchanged.status).toBe(200);
    expect((await unchanged.json()).resetPerformed).toBe(false);
    expect(deleteCompletionsEq).not.toHaveBeenCalled();

    // 2. Changed URL -> resets survey_completions & certificates
    const changed = await adminSurveysPatch(
      new Request("http://localhost:3000/api/admin/surveys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          surveyType: "pre_survey",
          surveyUrl: "https://example.com/new-pre-survey",
        }),
      })
    );
    expect(changed.status).toBe(200);
    const changedJson = (await changed.json()) as {
      resetPerformed: boolean;
      resetCompletionsCount: number;
      resetCertificatesCount: number;
    };
    expect(changedJson.resetPerformed).toBe(true);
    expect(changedJson.resetCompletionsCount).toBe(2);
    expect(changedJson.resetCertificatesCount).toBe(1);
    expect(deleteCompletionsEq).toHaveBeenCalledWith("survey_type", "pre_survey");
  });

  it("validates Step 2 links, rejects private Docs/Drive MP3, allows public files, and syncs to Google Sheet", async () => {
    const token = createSessionToken({
      role: "ambassador",
      email: "akilrmhss@gmail.com",
      ambassadorId: "33333333-3333-3333-3333-333333333333",
      fullName: "Akil S",
    });

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: token }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      // 1. Rejects non-Google Docs URL
      const badDocHost = await submissionsPost(
        new Request("http://localhost:3000/api/ambassador/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            geminiPlan2027Link: "https://share.gemini.google/plan2027",
            generatedImageDriveLink: "https://drive.google.com/file/d/1PublicImgId12345/view",
            googleDocsPublicLink: "https://example.com/private.docx",
            lyriaChatLink: "https://share.gemini.google/lyriachat",
            lyriaMp3DriveLink: "https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa/view",
          }),
        })
      );
      expect(badDocHost.status).toBe(400);

      // 2. Rejects Private Google Docs redirecting to accounts.google.com
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("docs.google.com")) {
          return new Response("", {
            status: 302,
            headers: { location: "https://accounts.google.com/v3/signin/identifier" },
          });
        }
        if (url.includes("1PublicImgId12345")) {
          return new Response("PNG", {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-disposition": 'attachment; filename="generated-art.png"',
            },
          });
        }
        return new Response("", {
          status: 200,
          headers: {
            "content-type": "audio/mpeg",
            "content-disposition": 'attachment; filename="lyria-song.mp3"',
          },
        });
      });

      const privateDoc = await submissionsPost(
        new Request("http://localhost:3000/api/ambassador/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            geminiPlan2027Link: "https://share.gemini.google/plan2027",
            generatedImageDriveLink: "https://drive.google.com/file/d/1PublicImgId12345/view",
            googleDocsPublicLink: "https://docs.google.com/document/d/1PrivateDocId12345/edit",
            lyriaChatLink: "https://share.gemini.google/lyriachat",
            lyriaMp3DriveLink: "https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa/view",
          }),
        })
      );
      expect(privateDoc.status).toBe(400);
      expect((await privateDoc.json()).error).toContain("Private/Restricted");

      // 3. Rejects Private Google Drive Generated Image
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("1PrivateImgId12345")) {
          return new Response("", { status: 403 });
        }
        if (url.includes("docs.google.com")) {
          return new Response("<html><title>2027 Plan - Google Docs</title></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("", {
          status: 200,
          headers: {
            "content-type": "audio/mpeg",
            "content-disposition": 'attachment; filename="lyria-song.mp3"',
          },
        });
      });

      const privateImg = await submissionsPost(
        new Request("http://localhost:3000/api/ambassador/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            geminiPlan2027Link: "https://share.gemini.google/plan2027",
            generatedImageDriveLink: "https://drive.google.com/file/d/1PrivateImgId12345/view",
            googleDocsPublicLink: "https://docs.google.com/document/d/1PublicDocId12345/edit",
            lyriaChatLink: "https://share.gemini.google/lyriachat",
            lyriaMp3DriveLink: "https://drive.google.com/file/d/1PublicMp3Id12345/view",
          }),
        })
      );
      expect(privateImg.status).toBe(400);
      expect((await privateImg.json()).error).toContain("Private/Restricted");

      // 4. Rejects Private Google Drive MP3
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("1PublicImgId12345")) {
          return new Response("PNG", {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-disposition": 'attachment; filename="generated-art.png"',
            },
          });
        }
        if (url.includes("docs.google.com")) {
          return new Response("<html><title>2027 Plan - Google Docs</title></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("", { status: 403 });
      });

      const privateMp3 = await submissionsPost(
        new Request("http://localhost:3000/api/ambassador/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            geminiPlan2027Link: "https://share.gemini.google/plan2027",
            generatedImageDriveLink: "https://drive.google.com/file/d/1PublicImgId12345/view",
            googleDocsPublicLink: "https://docs.google.com/document/d/1PublicDocId12345/edit",
            lyriaChatLink: "https://share.gemini.google/lyriachat",
            lyriaMp3DriveLink: "https://drive.google.com/file/d/1PrivateMp3Id12345/view",
          }),
        })
      );
      expect(privateMp3.status).toBe(400);
      expect((await privateMp3.json()).error).toContain("Private/Restricted");

      // 5. Accepts Public Generated Image (Drive) + Public Google Docs + Public Drive .mp3
      fetchSpy.mockImplementation(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("docs.google.com")) {
          return new Response("<html><title>2027 Plan - Google Docs</title></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        if (url.includes("1PublicImgId12345")) {
          if (url.includes("/uc?export=download")) {
            return new Response("PNG", {
              status: 200,
              headers: {
                "content-type": "image/png",
                "content-disposition": 'attachment; filename="generated-art.png"',
              },
            });
          }
          return new Response("<html><title>generated-art.png - Google Drive</title></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        if (url.includes("/uc?export=download")) {
          return new Response("ID3", {
            status: 200,
            headers: {
              "content-type": "audio/mpeg",
              "content-disposition": 'attachment; filename="my-lyria-track.mp3"',
            },
          });
        }
        return new Response("<html><title>my-lyria-track.mp3 - Google Drive</title></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      });

      mockCheckEligibility.mockResolvedValue({
        eligible: false,
        preCompletedAt: null,
        postCompletedAt: null,
      });
      mockSyncToSheet.mockResolvedValue({ synced: true, updatedRow: 2 });

      mockSupabase.from.mockImplementation((table: string) => {
        if (table === "ambassadors") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: "33333333-3333-3333-3333-333333333333",
                      email: "akilrmhss@gmail.com",
                      full_name: "Akil S",
                      is_active: true,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "ambassador_submissions") {
          return {
            upsert: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    gemini_plan_2027_link: "https://share.gemini.google/plan2027",
                    generated_image_drive_link: "https://drive.google.com/file/d/1PublicImgId12345/view",
                    google_docs_public_link: "https://docs.google.com/document/d/1PublicDocId12345/edit",
                    lyria_chat_link: "https://share.gemini.google/lyriachat",
                    lyria_mp3_drive_link: "https://drive.google.com/file/d/1PublicMp3Id12345/view",
                    sheet_synced: true,
                    sheet_sync_error: null,
                    submitted_at: "2026-12-17T10:00:00.000Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });

      const ok = await submissionsPost(
        new Request("http://localhost:3000/api/ambassador/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            geminiPlan2027Link: "https://share.gemini.google/plan2027",
            generatedImageDriveLink: "https://drive.google.com/file/d/1PublicImgId12345/view",
            googleDocsPublicLink: "https://docs.google.com/document/d/1PublicDocId12345/edit",
            lyriaChatLink: "https://share.gemini.google/lyriachat",
            lyriaMp3DriveLink: "https://drive.google.com/file/d/1PublicMp3Id12345/view",
          }),
        })
      );
      expect(ok.status).toBe(200);
      const okJson = (await ok.json()) as {
        ok: boolean;
        submission: { sheetSynced: boolean; googleDocsPublicLink: string };
      };
      expect(okJson.ok).toBe(true);
      expect(okJson.submission.sheetSynced).toBe(true);
      expect(okJson.submission.googleDocsPublicLink).toBe(
        "https://docs.google.com/document/d/1PublicDocId12345/edit"
      );
      expect(mockSyncToSheet).toHaveBeenCalledWith({
        email: "akilrmhss@gmail.com",
        fullName: "Akil S",
        geminiPlan2027Link: "https://share.gemini.google/plan2027",
        generatedImageDriveLink: "https://drive.google.com/file/d/1PublicImgId12345/view",
        googleDocsPublicLink: "https://docs.google.com/document/d/1PublicDocId12345/edit",
        lyriaChatLink: "https://share.gemini.google/lyriachat",
        lyriaMp3DriveLink: "https://drive.google.com/file/d/1PublicMp3Id12345/view",
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("blocks non-admins from admin reset and clears logs and progress for admin", async () => {
    const ambToken = createSessionToken({
      role: "ambassador",
      email: "akilrmhss@gmail.com",
      ambassadorId: "33333333-3333-3333-3333-333333333333",
      fullName: "Akil S",
    });

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: ambToken }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);

    const forbidden = await adminResetPost(
      new Request("http://localhost:3000/api/admin/reset", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      })
    );
    expect(forbidden.status).toBe(403);

    const adminToken = createSessionToken({
      role: "admin",
      email: "harikrishnadk2007@gmail.com",
      fullName: "Administrator",
    });

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: adminToken }),
    } as unknown as Awaited<ReturnType<typeof cookies>>);

    const makeDeleteChain = (rows: Array<{ id: string }>) => ({
      delete: () => ({
        not: () => ({
          select: vi.fn().mockResolvedValue({ data: rows, error: null }),
        }),
      }),
    });

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === "certificates") {
        return {
          select: vi.fn().mockResolvedValue({
            data: [{ id: "cert1", certificate_url: "generated/1/cert.pdf" }],
            error: null,
          }),
          ...makeDeleteChain([{ id: "cert1" }]),
        };
      }
      if (table === "ambassador_submissions") {
        return makeDeleteChain([{ id: "sub1" }, { id: "sub2" }]);
      }
      if (table === "app_settings") {
        return {
          delete: () => ({
            like: () => ({
              select: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === "survey_completions") {
        return makeDeleteChain([{ id: "comp1" }, { id: "comp2" }, { id: "comp3" }]);
      }
      if (table === "audit_logs") {
        return makeDeleteChain([{ id: "log1" }, { id: "log2" }]);
      }
      return {};
    });

    const ok = await adminResetPost(
      new Request("http://localhost:3000/api/admin/reset", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      })
    );
    expect(ok.status).toBe(200);
    const json = (await ok.json()) as {
      ok: boolean;
      deleted: {
        auditLogs: number;
        surveyCompletions: number;
        submissions: number;
        certificates: number;
        storagePdfs: number;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.deleted).toEqual({
      auditLogs: 2,
      surveyCompletions: 3,
      submissions: 2,
      certificates: 1,
      storagePdfs: 1,
    });
  });
});
