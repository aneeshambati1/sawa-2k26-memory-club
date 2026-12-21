/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Selectable-text PDF Certificate Generator (jsPDF vector output).
   Uses verified backend participant data and preserves selectable text.
   ========================================================================== */

import { jsPDF } from "jspdf";

export interface CertificateRecord {
  name: string;
  registration_id: string;
  campus: string;
  participant_type: "Student" | "Staff";
  category: string;
  identity_title?: string;
  registered_on?: string;
  years?: string;
  event?: string;
}

export function generateCertificatePDF(record: CertificateRecord): void {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const w = 297;
  const h = 210;

  // Warm parchment background
  doc.setFillColor(249, 244, 234);
  doc.rect(0, 0, w, h, "F");

  // Outer institutional forest-slate border
  doc.setDrawColor(28, 42, 54);
  doc.setLineWidth(1.6);
  doc.rect(9, 9, w - 18, h - 18);

  // Inner antique brass hairline border
  doc.setDrawColor(168, 128, 62);
  doc.setLineWidth(0.6);
  doc.rect(13, 13, w - 26, h - 26);

  // Corner brass flourishes
  const corners = [
    [13, 13],
    [w - 13, 13],
    [13, h - 13],
    [w - 13, h - 13],
  ];
  doc.setFillColor(168, 128, 62);
  for (const [cx, cy] of corners) {
    doc.circle(cx, cy, 1.4, "F");
  }

  // Crest emblem (vector compass & arch)
  const ex = w / 2;
  const ey = 36;
  doc.setDrawColor(168, 128, 62);
  doc.setLineWidth(0.7);
  doc.circle(ex, ey, 11, "S");
  doc.setDrawColor(28, 42, 54);
  doc.setLineWidth(0.45);
  doc.circle(ex, ey, 9.2, "S");
  doc.setFont("times", "bold");
  doc.setFontSize(9);
  doc.setTextColor(28, 42, 54);
  doc.text("UNVI", ex, ey + 1.2, { align: "center" });
  doc.setFontSize(5.5);
  doc.setTextColor(142, 106, 46);
  doc.text("2K26", ex, ey + 5.2, { align: "center" });

  // Event header (selectable text)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(126, 94, 42);
  doc.text((record.event || "UNVI 2K26 — THE MEMORY CLUB").toUpperCase(), ex, 55, {
    align: "center",
    charSpace: 1.4,
  });

  // Main Certificate title
  const isStaff = record.participant_type === "Staff";
  doc.setFont("times", "bold");
  doc.setFontSize(26);
  doc.setTextColor(24, 34, 46);
  doc.text(
    isStaff ? "Certificate of Appreciation" : "Certificate of Participation",
    ex,
    72,
    { align: "center" },
  );

  // Brass divider rule
  doc.setDrawColor(168, 128, 62);
  doc.setLineWidth(0.65);
  doc.line(ex - 42, 78, ex + 42, 78);

  // Subtitle
  doc.setFont("times", "italic");
  doc.setFontSize(13);
  doc.setTextColor(84, 78, 68);
  doc.text("This certifies that", ex, 92, { align: "center" });

  // Recipient Name (large selectable serif text)
  doc.setFont("times", "bold");
  doc.setFontSize(34);
  doc.setTextColor(24, 34, 46);
  const safeName = (record.name || "Participant").slice(0, 48);
  doc.text(safeName, ex, 110, { align: "center", maxWidth: 230 });

  // Underline beneath name
  doc.setDrawColor(198, 184, 156);
  doc.setLineWidth(0.35);
  doc.line(ex - 78, 115, ex + 78, 115);

  // Message
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11.5);
  doc.setTextColor(68, 66, 62);
  const message = isStaff
    ? "is honoured with heartfelt gratitude for the guidance, dedication, and care brought to the UNVI 2K26 community."
    : "is formally recorded as a founding member of the UNVI 2K26 Memory Club archive across our four campuses.";
  doc.text(message, ex, 127, { align: "center", maxWidth: 210 });

  // Details line (Campus · Category · Identity)
  const metaParts = [record.campus, record.category, record.identity_title].filter(Boolean);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(46, 68, 86);
  doc.text(metaParts.join("   ·   "), ex, 139, { align: "center", maxWidth: 225 });

  // Registration ID Plaque (vector box + selectable text)
  const boxW = 92;
  const boxH = 14;
  doc.setFillColor(239, 232, 217);
  doc.setDrawColor(168, 128, 62);
  doc.setLineWidth(0.45);
  doc.roundedRect(ex - boxW / 2, 148, boxW, boxH, 2, 2, "FD");
  doc.setFont("courier", "bold");
  doc.setFontSize(12);
  doc.setTextColor(28, 42, 54);
  doc.text(`ID: ${record.registration_id}`, ex, 157, { align: "center" });

  // Footer columns (selectable metadata)
  const formattedDate = (() => {
    try {
      return new Date(record.registered_on || Date.now()).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    } catch {
      return "2026";
    }
  })();

  doc.setDrawColor(192, 178, 150);
  doc.setLineWidth(0.35);
  doc.line(34, 180, 96, 180);
  doc.line(w - 96, 180, w - 34, 180);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(28, 42, 54);
  doc.text(formattedDate, 65, 177, { align: "center" });
  doc.text(record.years || "2025 — 2027", w - 65, 177, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(102, 96, 86);
  doc.text("DATE OF RECORD", 65, 185, { align: "center" });
  doc.text("UNVI ARCHIVE EDITION", w - 65, 185, { align: "center" });
  doc.text("Benz Circle  ·  HT Line  ·  Novotel  ·  Edupugallu", ex, 185, { align: "center" });

  const safeFileId = (record.registration_id || "member").replace(/[^A-Za-z0-9_-]/g, "");
  doc.save(`UNVI-2K26-Certificate-${safeFileId}.pdf`);
}
