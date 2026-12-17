import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { ExcelSyncError, parseExcelBuffer } from "@/lib/excel";
import { fetchAllRows } from "@/lib/supabase";

describe("Excel parser", () => {
  it("parses xlsx workbooks, normalizes emails, skips blank rows, and tracks duplicates/invalid rows", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Ambassadors");
    sheet.addRow(["Email ID", "Full Name", "Mobile Number", "College Name", "Department"]);
    sheet.addRow(["  ALICE@College.EDU ", "Alice Kumar", "9876543210", "NIT Trichy", "CSE"]);
    sheet.addRow(["", "", "", "", ""]);
    sheet.addRow(["alice@college.edu", "Alice Duplicate", "9876543210", "NIT Trichy", "CSE"]);
    sheet.addRow(["invalid-email", "Bad Row", "9999999999", "ABC College", "ECE"]);
    sheet.addRow(["bob@example.com", "Bob Raj", "9123456789", "IIT Madras", "AI"]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const result = await parseExcelBuffer(buf);

    expect(result.ambassadors).toHaveLength(2);
    expect(result.ambassadors[0]).toEqual({
      email: "alice@college.edu",
      fullName: "Alice Kumar",
      mobileNumber: "9876543210",
      collegeName: "NIT Trichy",
      department: "CSE",
    });
    expect(result.ambassadors[1].email).toBe("bob@example.com");
    expect(result.duplicateEmails).toEqual(["alice@college.edu"]);
    expect(result.invalidRows).toHaveLength(1);
    expect(result.invalidRows[0].email).toBe("invalid-email");
  });

  it("parses CSV spreadsheets cleanly", async () => {
    const csv = [
      "Email ID,Full Name,Mobile Number,College Name,Department",
      "charlie@example.com,Charlie S,9000000000,VIT,IT",
    ].join("\n");

    const result = await parseExcelBuffer(Buffer.from(csv, "utf8"), "text/csv");
    expect(result.ambassadors).toHaveLength(1);
    expect(result.ambassadors[0].fullName).toBe("Charlie S");
  });

  it("rejects sheets missing an Email ID column", async () => {
    const csv = ["Name,College", "Charlie,VIT"].join("\n");
    await expect(parseExcelBuffer(Buffer.from(csv, "utf8"), "text/csv")).rejects.toThrow(
      ExcelSyncError
    );
  });

  it("handles nested hyperlink + richText email cells exported by Google Sheets", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Sheet1");
    sheet.addRow(["Name", "Mail Id", "mobile No", "Drive Link", "Gemini Chat"]);
    const row = sheet.addRow(["Akil S", "", "9842651523", "", ""]);
    row.getCell(2).value = {
      text: { richText: [{ text: "akilrmhss@gmail.com" }] } as unknown as string,
      hyperlink: "mailto:akilrmhss@gmail.com",
    };

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const result = await parseExcelBuffer(buf);
    expect(result.ambassadors).toHaveLength(1);
    expect(result.ambassadors[0].email).toBe("akilrmhss@gmail.com");
    expect(result.ambassadors[0].fullName).toBe("Akil S");
    expect(result.ambassadors[0].mobileNumber).toBe("9842651523");
  });

  it("paginates beyond 1000 rows cleanly with fetchAllRows", async () => {
    const dataset = Array.from({ length: 3005 }, (_, i) => ({ id: i + 1 }));
    const rows = await fetchAllRows(async (from, to) => ({
      data: dataset.slice(from, to + 1),
      error: null,
    }));
    expect(rows).toHaveLength(3005);
    expect(rows[0].id).toBe(1);
    expect(rows[3004].id).toBe(3005);
  });
});
