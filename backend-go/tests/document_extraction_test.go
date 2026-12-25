package tests

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"threeshots-backend/internal/routes"
	"threeshots-backend/internal/services"
)

func buildTestDOCX(t *testing.T, documentXML string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("word/document.xml")
	if err != nil {
		t.Fatalf("create zip entry: %v", err)
	}
	if _, err := w.Write([]byte(documentXML)); err != nil {
		t.Fatalf("write zip entry: %v", err)
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
	return buf.Bytes()
}

func TestDetectDocumentMIME(t *testing.T) {
	if _, err := services.DetectDocumentMIME(nil); err == nil {
		t.Fatal("expected error for empty file")
	}
	if _, err := services.DetectDocumentMIME([]byte("MZ\x90\x00fake-exe")); err == nil {
		t.Fatal("expected error for spoofed executable")
	}
	if m, err := services.DetectDocumentMIME([]byte("%PDF-1.7\nhello")); err != nil || m != "application/pdf" {
		t.Fatalf("expected application/pdf, got %q err=%v", m, err)
	}
	if m, err := services.DetectDocumentMIME([]byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00}); err != nil || m != "image/jpeg" {
		t.Fatalf("expected image/jpeg, got %q err=%v", m, err)
	}
	if m, err := services.DetectDocumentMIME([]byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}); err != nil || m != "image/png" {
		t.Fatalf("expected image/png, got %q err=%v", m, err)
	}

	// Valid DOCX
	docx := buildTestDOCX(t, `<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>`)
	if m, err := services.DetectDocumentMIME(docx); err != nil || m != "application/vnd.openxmlformats-officedocument.wordprocessingml.document" {
		t.Fatalf("expected DOCX mime, got %q err=%v", m, err)
	}

	// Spoofed ZIP without word/document.xml
	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)
	f, _ := zw.Create("random.txt")
	_, _ = f.Write([]byte("not a docx"))
	_ = zw.Close()
	if _, err := services.DetectDocumentMIME(zipBuf.Bytes()); err == nil {
		t.Fatal("expected error for ZIP missing word/document.xml")
	}
}

func TestExtractDOCXTextAndTables(t *testing.T) {
	xmlBody := `<?xml version="1.0"?>
<w:document>
  <w:body>
    <w:p><w:r><w:t>Conference Title: AI Innovation Summit</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Programme Venue</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Mumbai Convention Hall</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Maximum Participants</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>300</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`

	data := buildTestDOCX(t, xmlBody)
	text, err := services.ExtractDOCXTextAndTables(data)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	for _, want := range []string{"AI Innovation Summit", "Programme Venue | Mumbai Convention Hall", "Maximum Participants | 300"} {
		if !strings.Contains(text, want) {
			t.Fatalf("expected extracted DOCX text to contain %q, got:\n%s", want, text)
		}
	}
}

func TestProcessUploadedPDFAndImage(t *testing.T) {
	minimalPDF := []byte("%PDF-1.4\n1 0 obj << /Length 64 >> stream\nBT /F1 12 Tf (AI Innovation Summit Mumbai 2027-02-15 300 guests) Tj ET\nendstream\nendobj\n%%EOF\n")
	doc, meta, _ := services.ProcessUploadedDocument(context.Background(), "proposal.pdf", minimalPDF)
	if doc == nil {
		t.Fatalf("expected PDF doc, got nil (meta=%+v)", meta)
	}
	if !strings.Contains(doc.ExtractedText, "AI Innovation Summit") {
		t.Fatalf("expected extracted PDF text to contain event title, got: %q", doc.ExtractedText)
	}

	pngBytes := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D}
	imgDoc, imgMeta, _ := services.ProcessUploadedDocument(context.Background(), "flyer.png", pngBytes)
	if imgDoc == nil {
		t.Fatalf("expected image doc, got nil (meta=%+v)", imgMeta)
	}
	if !imgDoc.RequiresOcr && imgMeta.ExtractionMode != "tesseract" {
		t.Fatalf("expected OCR routing for PNG, got mode=%s requiresOcr=%v", imgMeta.ExtractionMode, imgDoc.RequiresOcr)
	}
}

func TestNormalizeAndValidateExtractedData(t *testing.T) {
	schema := append(services.DefaultEventFieldSchema(),
		services.EventFieldDescriptor{Key: "contactEmail", Label: "Contact Email", Type: "email"},
		services.EventFieldDescriptor{Key: "contactPhone", Label: "Contact Phone", Type: "phone"},
	)

	src := "proposal.pdf"
	raw := map[string]services.ExtractedField{
		"name":         {Value: "AI Innovation Summit", Confidence: 0.96, SourceDocument: &src},
		"category":     {Value: "conference", Confidence: 0.92, SourceDocument: &src},
		"date":         {Value: "15 February 2027", Confidence: 0.94, SourceDocument: &src},
		"startTime":    {Value: "9:30 AM", Confidence: 0.88, SourceDocument: &src},
		"endTime":      {Value: "09:00", Confidence: 0.85, SourceDocument: &src}, // invalid range vs 09:30
		"guestCount":   {Value: "250", Confidence: 0.65, SourceDocument: &src},   // low confidence -> review
		"budget":       {Value: "₹2,50,000", Confidence: 0.91, SourceDocument: &src, Conflicts: []services.ConflictOption{{Value: 200000, SourceDocument: "quote.docx", Confidence: 0.8}}},
		"contactEmail": {Value: "invalid-email", Confidence: 0.9, SourceDocument: &src},
		"contactPhone": {Value: "+91 98765 43210", Confidence: 0.9, SourceDocument: &src},
	}

	norm, summary, warnings := services.NormalizeAndValidateExtractedData(schema, raw)
	if norm["category"].Value != "Conference" {
		t.Fatalf("expected normalized category 'Conference', got %v", norm["category"].Value)
	}
	if norm["date"].Value != "2027-02-15" {
		t.Fatalf("expected normalized date '2027-02-15', got %v", norm["date"].Value)
	}
	if norm["startTime"].Value != "09:30" {
		t.Fatalf("expected normalized startTime '09:30', got %v", norm["startTime"].Value)
	}
	if !norm["endTime"].NeedsReview || len(warnings) == 0 {
		t.Fatalf("expected cross-field endTime warning, got review=%v warnings=%v", norm["endTime"].NeedsReview, warnings)
	}
	if !norm["guestCount"].NeedsReview {
		t.Fatal("expected low-confidence guestCount to be flagged needsReview")
	}
	if !norm["budget"].NeedsReview {
		t.Fatal("expected conflicting budget to be flagged needsReview")
	}
	if norm["contactEmail"].Value != nil {
		t.Fatalf("expected invalid email to become nil, got %v", norm["contactEmail"].Value)
	}
	if norm["contactPhone"].Value != "+91 98765 43210" {
		t.Fatalf("expected valid phone preserved, got %v", norm["contactPhone"].Value)
	}
	if summary.TotalFields != len(schema) || summary.MappedFields == 0 || summary.MissingFields == 0 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
}

func TestExtractDocumentEndpointRequiresAuth(t *testing.T) {
	router := routes.NewRouter(testConfig(), nil, &stubAgentClient{}, nil)
	req := httptest.NewRequest(http.MethodPost, "/api/events/extract-document-data", strings.NewReader(""))
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized without token, got %d", w.Code)
	}
}
