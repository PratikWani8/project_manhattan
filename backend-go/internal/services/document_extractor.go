package services

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	agentv1 "threeshots-backend/proto/agentv1"
)

const (
	MaxDocumentFiles      = 5
	MaxDocumentSizeBytes  = 10 * 1024 * 1024 // 10 MB per file
	MaxUploadRequestBytes = 25 * 1024 * 1024 // 25 MB total request
	maxImageDataURLBytes  = 4 * 1024 * 1024  // cap base64 image payload sent over gRPC
)

// EventFieldDescriptor describes a single event form field for schema-aware AI mapping.
type EventFieldDescriptor struct {
	Key         string   `json:"key"`
	Label       string   `json:"label"`
	Description string   `json:"description"`
	Type        string   `json:"type"` // string | text | date | time | number | integer | boolean | enum | list | email | phone
	Options     []string `json:"options,omitempty"`
	Min         *float64 `json:"min,omitempty"`
	Max         *float64 `json:"max,omitempty"`
	Rules       string   `json:"rules,omitempty"`
}

// DocumentProcessMeta describes what happened to each uploaded file.
type DocumentProcessMeta struct {
	Filename       string `json:"filename"`
	MimeType       string `json:"mimeType"`
	SizeBytes      int64  `json:"sizeBytes"`
	Status         string `json:"status"` // extracted | ocr_pending | ocr_completed | empty | error
	TextLength     int    `json:"textLength"`
	ExtractionMode string `json:"extractionMode"` // pdftotext | pdf_fallback | docx_xml | tesseract | groq_vision | none
	Error          string `json:"error,omitempty"`
}

type ConflictOption struct {
	Value          any     `json:"value"`
	SourceDocument string  `json:"sourceDocument"`
	Confidence     float64 `json:"confidence"`
}

type SourceReference struct {
	Document string `json:"document"`
	Page     *int   `json:"page,omitempty"`
}

type ExtractedField struct {
	Value          any              `json:"value"`
	Confidence     float64          `json:"confidence"`
	SourceDocument *string          `json:"sourceDocument"`
	Source         *SourceReference `json:"source,omitempty"`
	Reason         *string          `json:"reason,omitempty"`
	NeedsReview    bool             `json:"needsReview"`
	Conflicts      []ConflictOption `json:"conflicts"`
}

type ExtractionSummary struct {
	TotalFields   int `json:"totalFields"`
	MappedFields  int `json:"mappedFields"`
	NeedsReview   int `json:"needsReview"`
	MissingFields int `json:"missingFields"`
}

func f64Ptr(v float64) *float64 { return &v }

// DefaultEventFieldSchema returns descriptors matching CreateEventPage.tsx.
func DefaultEventFieldSchema() []EventFieldDescriptor {
	return []EventFieldDescriptor{
		{Key: "name", Label: "Event Name", Description: "Official title or name of the event, conference, festival, workshop, or celebration.", Type: "string", Rules: "min 2 characters"},
		{Key: "category", Label: "Category", Description: "Event category matching one of the allowed options.", Type: "enum", Options: []string{"College festival", "Workshop", "Conference", "Birthday", "Wedding", "Corporate event", "Concert", "Community event", "Custom event"}},
		{Key: "date", Label: "Event Date", Description: "Primary commencement/start date of the event.", Type: "date", Rules: "YYYY-MM-DD"},
		{Key: "startTime", Label: "Start Time", Description: "Event start time in 24-hour HH:mm format.", Type: "time", Rules: "HH:mm"},
		{Key: "endTime", Label: "End Time", Description: "Event end time in 24-hour HH:mm format.", Type: "time", Rules: "HH:mm, must be after startTime"},
		{Key: "durationHours", Label: "Duration (Hours)", Description: "Total duration of the event in hours.", Type: "number", Min: f64Ptr(0.5), Max: f64Ptr(168)},
		{Key: "location", Label: "Location / City", Description: "City, campus, or primary geographic location where the event takes place.", Type: "string", Rules: "min 2 characters"},
		{Key: "isOutdoor", Label: "Outdoor Venue", Description: "Whether the event is held outdoors or open-air.", Type: "boolean"},
		{Key: "guestCount", Label: "Estimated Guests", Description: "Expected or maximum number of attendees / participants / guests.", Type: "integer", Min: f64Ptr(1)},
		{Key: "style", Label: "Preferred Style", Description: "Theme, tone, or style such as Corporate Minimal, Formal, Festival Stage.", Type: "string"},
		{Key: "description", Label: "Event Description", Description: "Overview describing agenda, audience, objectives, and key details.", Type: "text", Rules: "min 10 characters"},
		{Key: "activitiesText", Label: "Activities", Description: "Comma-separated list of planned sessions, tracks, or activities.", Type: "list"},
		{Key: "catering", Label: "Catering Requirements", Description: "Food, beverage, meal, or dietary requirements.", Type: "string"},
		{Key: "venue", Label: "Venue Requirements", Description: "Specific hall, auditorium, breakout room, or accessibility requirements.", Type: "string"},
		{Key: "equipmentText", Label: "Equipment Requirements", Description: "Comma-separated AV, stage, lighting, mic, projector, or power equipment.", Type: "list"},
		{Key: "special", Label: "Special Requirements / Constraints", Description: "Permits, safety clearances, curfews, VIP security, or special constraints.", Type: "string"},
		{Key: "budget", Label: "Total Available Budget", Description: "Total approved or planned budget amount as a plain number.", Type: "number", Min: f64Ptr(100)},
		{Key: "currency", Label: "Currency", Description: "3-letter currency code.", Type: "enum", Options: []string{"INR", "USD", "EUR", "GBP"}},
		{Key: "budgetPrioritiesText", Label: "Budget Priorities", Description: "Comma-separated priority spending categories.", Type: "list"},
		{Key: "emergencyReservePercent", Label: "Emergency Reserve Preference (%)", Description: "Percentage of total budget reserved for emergencies/contingency.", Type: "number", Min: f64Ptr(0), Max: f64Ptr(50)},
	}
}

// DetectDocumentMIME inspects actual file content (magic bytes / ZIP entries) rather than extension alone.
func DetectDocumentMIME(data []byte) (string, error) {
	if len(data) == 0 {
		return "", errors.New("file is empty")
	}
	if len(data) >= 5 && bytes.HasPrefix(data, []byte("%PDF-")) {
		return "application/pdf", nil
	}
	if len(data) >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF {
		return "image/jpeg", nil
	}
	if len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
		return "image/png", nil
	}
	if len(data) >= 4 && bytes.HasPrefix(data, []byte("PK\x03\x04")) {
		if isValidDOCX(data) {
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nil
		}
		return "", errors.New("unsupported ZIP archive (missing word/document.xml for DOCX)")
	}
	return "", errors.New("unsupported or invalid file content; only PDF, DOCX, JPG/JPEG, and PNG are allowed")
}

func isValidDOCX(data []byte) bool {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false
	}
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			return true
		}
	}
	return false
}

// ProcessUploadedDocument extracts text (or prepares image OCR input) safely without persisting files.
func ProcessUploadedDocument(ctx context.Context, filename string, data []byte) (*agentv1.ExtractedDocumentInput, DocumentProcessMeta, []string) {
	safeName := sanitizeFilename(filename)
	meta := DocumentProcessMeta{
		Filename:  safeName,
		SizeBytes: int64(len(data)),
		Status:    "error",
	}

	if int64(len(data)) > MaxDocumentSizeBytes {
		meta.Error = fmt.Sprintf("File exceeds maximum size limit of %d MB", MaxDocumentSizeBytes/(1024*1024))
		return nil, meta, nil
	}

	mimeType, err := DetectDocumentMIME(data)
	if err != nil {
		meta.Error = err.Error()
		return nil, meta, nil
	}
	meta.MimeType = mimeType

	var warnings []string
	var extractedText string
	var imageDataURL string
	requiresOCR := false

	switch mimeType {
	case "application/pdf":
		text, mode := extractPDFText(ctx, data)
		extractedText = strings.TrimSpace(text)
		meta.ExtractionMode = mode
		if len(nonSpaceChars(extractedText)) < 30 {
			requiresOCR = true
			if ocrText, ok := tryOCRPDF(ctx, data); ok && len(nonSpaceChars(ocrText)) >= 10 {
				extractedText = strings.TrimSpace(ocrText)
				meta.ExtractionMode = "tesseract"
				meta.Status = "ocr_completed"
				requiresOCR = false
			} else {
				warnings = append(warnings, fmt.Sprintf("'%s' appears to be a scanned or image-based PDF with little selectable text. Upload page images (PNG/JPG) or ensure OCR tools are installed for best accuracy.", safeName))
				if len(nonSpaceChars(extractedText)) == 0 {
					meta.Status = "empty"
				} else {
					meta.Status = "extracted"
				}
			}
		} else {
			meta.Status = "extracted"
		}

	case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
		text, err := ExtractDOCXTextAndTables(data)
		if err != nil {
			meta.Error = fmt.Sprintf("Failed to read DOCX document: %v", err)
			return nil, meta, nil
		}
		extractedText = strings.TrimSpace(text)
		meta.ExtractionMode = "docx_xml"
		if extractedText == "" {
			meta.Status = "empty"
			warnings = append(warnings, fmt.Sprintf("'%s' contains no readable text or tables.", safeName))
		} else {
			meta.Status = "extracted"
		}

	case "image/jpeg", "image/png":
		if ocrText, ok := tryTesseractImage(ctx, data, mimeType); ok && strings.TrimSpace(ocrText) != "" {
			extractedText = strings.TrimSpace(ocrText)
			meta.ExtractionMode = "tesseract"
			meta.Status = "ocr_completed"
		} else {
			requiresOCR = true
			if len(data) <= maxImageDataURLBytes {
				encoded := base64.StdEncoding.EncodeToString(data)
				imageDataURL = fmt.Sprintf("data:%s;base64,%s", mimeType, encoded)
				meta.ExtractionMode = "cloudflare_vision"
				meta.Status = "ocr_pending"
			} else {
				meta.Error = "Image is too large for remote vision OCR (max ~4 MB raw) and local Tesseract OCR is not available."
				return nil, meta, nil
			}
		}
	}

	meta.TextLength = len(extractedText)
	return &agentv1.ExtractedDocumentInput{
		Filename:      safeName,
		MimeType:      mimeType,
		ExtractedText: extractedText,
		ImageDataUrl:  imageDataURL,
		RequiresOcr:   requiresOCR,
	}, meta, warnings
}

func sanitizeFilename(name string) string {
	base := filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	base = strings.TrimSpace(base)
	if base == "" || base == "." || base == "/" {
		return "document"
	}
	return base
}

func nonSpaceChars(s string) string {
	var b strings.Builder
	for _, r := range s {
		if !unicode.IsSpace(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func extractPDFText(ctx context.Context, data []byte) (string, string) {
	if pdftotextPath, err := exec.LookPath("pdftotext"); err == nil {
		tmp, err := os.CreateTemp("", "threeshots-pdf-*.pdf")
		if err == nil {
			tmpPath := tmp.Name()
			defer os.Remove(tmpPath)
			if _, err := tmp.Write(data); err == nil {
				_ = tmp.Close()
				cmdCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				cmd := exec.CommandContext(cmdCtx, pdftotextPath, "-layout", tmpPath, "-")
				var out bytes.Buffer
				cmd.Stdout = &out
				if err := cmd.Run(); err == nil && len(strings.TrimSpace(out.String())) > 0 {
					return out.String(), "pdftotext"
				}
			} else {
				_ = tmp.Close()
			}
		}
	}
	// Pure-Go fallback extractor for digital PDFs when pdftotext is absent
	return extractPDFTextFallback(data), "pdf_fallback"
}

var (
	pdfStreamRe = regexp.MustCompile(`(?s)stream\r?\n(.*?)\r?\nendstream`)
	pdfTextRe   = regexp.MustCompile(`\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj`)
)

func extractPDFTextFallback(data []byte) string {
	var out strings.Builder
	matches := pdfStreamRe.FindAllSubmatch(data, -1)
	for _, m := range matches {
		if len(m) < 2 {
			continue
		}
		chunk := m[1]
		if zr, err := zlib.NewReader(bytes.NewReader(chunk)); err == nil {
			if decomp, err := io.ReadAll(io.LimitReader(zr, 4*1024*1024)); err == nil {
				chunk = decomp
			}
			_ = zr.Close()
		}
		for _, tm := range pdfTextRe.FindAllSubmatch(chunk, -1) {
			if len(tm) >= 2 {
				s := string(tm[1])
				s = strings.ReplaceAll(s, `\n`, "\n")
				s = strings.ReplaceAll(s, `\r`, " ")
				s = strings.ReplaceAll(s, `\t`, " ")
				s = strings.ReplaceAll(s, `\(`, "(")
				s = strings.ReplaceAll(s, `\)`, ")")
				s = strings.ReplaceAll(s, `\\`, `\`)
				out.WriteString(s)
				out.WriteRune(' ')
			}
		}
	}
	return out.String()
}

func tryOCRPDF(ctx context.Context, data []byte) (string, bool) {
	pdftoppmPath, err1 := exec.LookPath("pdftoppm")
	tesseractPath, err2 := exec.LookPath("tesseract")
	if err1 != nil || err2 != nil {
		return "", false
	}
	tmpDir, err := os.MkdirTemp("", "threeshots-pdfocr-*")
	if err != nil {
		return "", false
	}
	defer os.RemoveAll(tmpDir)

	pdfPath := filepath.Join(tmpDir, "input.pdf")
	if err := os.WriteFile(pdfPath, data, 0o600); err != nil {
		return "", false
	}
	prefix := filepath.Join(tmpDir, "page")
	cmdCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	if err := exec.CommandContext(cmdCtx, pdftoppmPath, "-png", "-r", "200", "-l", "5", pdfPath, prefix).Run(); err != nil {
		return "", false
	}
	entries, err := filepath.Glob(filepath.Join(tmpDir, "page-*.png"))
	if err != nil || len(entries) == 0 {
		return "", false
	}
	var combined strings.Builder
	for _, img := range entries {
		var out bytes.Buffer
		cmd := exec.CommandContext(cmdCtx, tesseractPath, img, "stdout")
		cmd.Stdout = &out
		if err := cmd.Run(); err == nil {
			combined.WriteString(out.String())
			combined.WriteRune('\n')
		}
	}
	return combined.String(), len(strings.TrimSpace(combined.String())) > 0
}

func tryTesseractImage(ctx context.Context, data []byte, mimeType string) (string, bool) {
	tesseractPath, err := exec.LookPath("tesseract")
	if err != nil {
		return "", false
	}
	ext := ".png"
	if mimeType == "image/jpeg" {
		ext = ".jpg"
	}
	tmp, err := os.CreateTemp("", "threeshots-ocr-*"+ext)
	if err != nil {
		return "", false
	}
	tmpPath := tmp.Name()
	defer os.Remove(tmpPath)
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return "", false
	}
	_ = tmp.Close()

	cmdCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	var out bytes.Buffer
	cmd := exec.CommandContext(cmdCtx, tesseractPath, tmpPath, "stdout")
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return "", false
	}
	return out.String(), true
}

// ExtractDOCXTextAndTables parses word/document.xml (and headers/footers) extracting paragraphs and tables in reading order.
func ExtractDOCXTextAndTables(data []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}

	var sections []string
	var docXML *zip.File
	var headerFooterFiles []*zip.File

	for _, f := range zr.File {
		switch {
		case f.Name == "word/document.xml":
			docXML = f
		case strings.HasPrefix(f.Name, "word/header") && strings.HasSuffix(f.Name, ".xml"):
			headerFooterFiles = append(headerFooterFiles, f)
		case strings.HasPrefix(f.Name, "word/footer") && strings.HasSuffix(f.Name, ".xml"):
			headerFooterFiles = append(headerFooterFiles, f)
		}
	}
	if docXML == nil {
		return "", errors.New("missing word/document.xml")
	}

	for _, f := range headerFooterFiles {
		if text, err := parseWordXML(f); err == nil && strings.TrimSpace(text) != "" {
			sections = append(sections, strings.TrimSpace(text))
		}
	}
	bodyText, err := parseWordXML(docXML)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(bodyText) != "" {
		sections = append(sections, strings.TrimSpace(bodyText))
	}
	return strings.Join(sections, "\n\n"), nil
}

func parseWordXML(f *zip.File) (string, error) {
	rc, err := f.Open()
	if err != nil {
		return "", err
	}
	defer rc.Close()

	dec := xml.NewDecoder(io.LimitReader(rc, 10*1024*1024))
	var out strings.Builder
	var inText bool
	var inTable bool
	var rowCells []string
	var cellBuf strings.Builder
	var inCell bool

	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "tbl":
				inTable = true
			case "tr":
				rowCells = rowCells[:0]
			case "tc":
				inCell = true
				cellBuf.Reset()
			case "t":
				inText = true
			case "tab":
				if inCell {
					cellBuf.WriteRune('\t')
				} else {
					out.WriteRune('\t')
				}
			case "br":
				if inCell {
					cellBuf.WriteRune(' ')
				} else {
					out.WriteRune('\n')
				}
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "t":
				inText = false
			case "p":
				if inCell {
					if cellBuf.Len() > 0 && !strings.HasSuffix(cellBuf.String(), " ") {
						cellBuf.WriteRune(' ')
					}
				} else {
					out.WriteRune('\n')
				}
			case "tc":
				if inCell {
					rowCells = append(rowCells, strings.TrimSpace(cellBuf.String()))
					inCell = false
				}
			case "tr":
				if inTable && len(rowCells) > 0 {
					out.WriteString(strings.Join(rowCells, " | "))
					out.WriteRune('\n')
				}
			case "tbl":
				inTable = false
				out.WriteRune('\n')
			}
		case xml.CharData:
			if inText {
				if inCell {
					cellBuf.Write(t)
				} else {
					out.Write(t)
				}
			}
		}
	}
	return out.String(), nil
}

var (
	time24Re   = regexp.MustCompile(`^(\d{1,2}):(\d{2})$`)
	time12Re   = regexp.MustCompile(`(?i)^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$`)
	emailRe    = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	phoneRe    = regexp.MustCompile(`^[+\d()\-\s]{7,20}$`)
	nonDigitRe = regexp.MustCompile(`[^\d.\-]`)
)

// NormalizeAndValidateExtractedData validates every AI-extracted field against the form schema
// and builds an accurate ExtractionSummary without fabricating missing values.
func NormalizeAndValidateExtractedData(
	schema []EventFieldDescriptor,
	raw map[string]ExtractedField,
) (map[string]ExtractedField, ExtractionSummary, []string) {
	result := make(map[string]ExtractedField, len(schema))
	var warnings []string

	schemaByKey := make(map[string]EventFieldDescriptor, len(schema))
	for _, f := range schema {
		schemaByKey[f.Key] = f
	}

	mapped := 0
	needsReview := 0
	missing := 0

	for _, desc := range schema {
		field, ok := raw[desc.Key]
		if !ok || field.Value == nil {
			result[desc.Key] = ExtractedField{
				Value:       nil,
				Confidence:  0,
				NeedsReview: false,
				Conflicts:   []ConflictOption{},
			}
			missing++
			continue
		}
		if field.Conflicts == nil {
			field.Conflicts = []ConflictOption{}
		}

		normalized, reason, valid := normalizeFieldValue(desc, field.Value)
		if !valid || normalized == nil {
			r := reason
			result[desc.Key] = ExtractedField{
				Value:          nil,
				Confidence:     0,
				SourceDocument: field.SourceDocument,
				Reason:         &r,
				NeedsReview:    true,
				Conflicts:      field.Conflicts,
			}
			missing++
			needsReview++
			continue
		}

		field.Value = normalized
		if reason != "" {
			r := reason
			if field.Reason == nil || *field.Reason == "" {
				field.Reason = &r
			}
		}
		if field.Confidence < 0 {
			field.Confidence = 0
		} else if field.Confidence > 1 {
			field.Confidence = 1
		}
		if field.Confidence < 0.75 || len(field.Conflicts) > 0 {
			field.NeedsReview = true
		}
		if field.Source == nil && field.SourceDocument != nil && *field.SourceDocument != "" {
			field.Source = &SourceReference{Document: *field.SourceDocument}
		} else if field.SourceDocument == nil && field.Source != nil && field.Source.Document != "" {
			docName := field.Source.Document
			field.SourceDocument = &docName
		}

		result[desc.Key] = field
		mapped++
		if field.NeedsReview {
			needsReview++
		}
	}

	// Cross-field validation: endTime should be after startTime
	if startField, ok1 := result["startTime"]; ok1 && startField.Value != nil {
		if endField, ok2 := result["endTime"]; ok2 && endField.Value != nil {
			sStr, sOK := startField.Value.(string)
			eStr, eOK := endField.Value.(string)
			if sOK && eOK && eStr <= sStr {
				msg := fmt.Sprintf("End time (%s) must be after start time (%s); please review.", eStr, sStr)
				endField.NeedsReview = true
				endField.Reason = &msg
				result["endTime"] = endField
				warnings = append(warnings, msg)
				needsReview++
			}
		}
	}

	summary := ExtractionSummary{
		TotalFields:   len(schema),
		MappedFields:  mapped,
		NeedsReview:   needsReview,
		MissingFields: missing,
	}
	return result, summary, warnings
}

func normalizeFieldValue(desc EventFieldDescriptor, val any) (any, string, bool) {
	switch desc.Type {
	case "date":
		s := strings.TrimSpace(fmt.Sprint(val))
		if s == "" {
			return nil, "", false
		}
		if d, ok := parseFlexibleDate(s); ok {
			return d, "", true
		}
		return nil, fmt.Sprintf("Unrecognized date format '%s'", s), false

	case "time":
		s := strings.TrimSpace(fmt.Sprint(val))
		if s == "" {
			return nil, "", false
		}
		if t, ok := parseFlexibleTime(s); ok {
			return t, "", true
		}
		return nil, fmt.Sprintf("Unrecognized time format '%s'", s), false

	case "number", "integer":
		num, ok := parseNumber(val)
		if !ok {
			return nil, fmt.Sprintf("Invalid numeric value '%v'", val), false
		}
		if desc.Min != nil && num < *desc.Min {
			return nil, fmt.Sprintf("Value %.2f is below minimum %.2f", num, *desc.Min), false
		}
		if desc.Max != nil && num > *desc.Max {
			return nil, fmt.Sprintf("Value %.2f exceeds maximum %.2f", num, *desc.Max), false
		}
		if desc.Type == "integer" {
			return int64(num + 0.5), "", true
		}
		return num, "", true

	case "boolean":
		switch b := val.(type) {
		case bool:
			return b, "", true
		case string:
			low := strings.ToLower(strings.TrimSpace(b))
			if low == "true" || low == "yes" || low == "outdoor" || low == "open-air" {
				return true, "", true
			}
			if low == "false" || low == "no" || low == "indoor" {
				return false, "", true
			}
		}
		return nil, fmt.Sprintf("Ambiguous boolean value '%v'", val), false

	case "enum":
		s := strings.TrimSpace(fmt.Sprint(val))
		if s == "" {
			return nil, "", false
		}
		for _, opt := range desc.Options {
			if strings.EqualFold(opt, s) {
				return opt, "", true
			}
		}
		return nil, fmt.Sprintf("Value '%s' does not match allowed options", s), false

	case "email":
		s := strings.TrimSpace(fmt.Sprint(val))
		if !emailRe.MatchString(s) {
			return nil, fmt.Sprintf("Invalid email address '%s'", s), false
		}
		return s, "", true

	case "phone":
		s := strings.TrimSpace(fmt.Sprint(val))
		if !phoneRe.MatchString(s) {
			return nil, fmt.Sprintf("Invalid phone number '%s'", s), false
		}
		return s, "", true

	case "list":
		switch v := val.(type) {
		case []any:
			var parts []string
			for _, item := range v {
				s := strings.TrimSpace(fmt.Sprint(item))
				if s != "" {
					parts = append(parts, s)
				}
			}
			if len(parts) == 0 {
				return nil, "", false
			}
			return strings.Join(parts, ", "), "", true
		case string:
			s := strings.TrimSpace(v)
			if s == "" {
				return nil, "", false
			}
			return s, "", true
		}
		return strings.TrimSpace(fmt.Sprint(val)), "", true

	default: // string, text
		s := strings.TrimSpace(fmt.Sprint(val))
		if s == "" || strings.EqualFold(s, "null") || strings.EqualFold(s, "n/a") {
			return nil, "", false
		}
		return s, "", true
	}
}

func parseFlexibleDate(s string) (string, bool) {
	layouts := []string{
		"2006-01-02",
		"2006/01/02",
		"02-01-2006",
		"02/01/2006",
		"01/02/2006",
		"2 January 2006",
		"02 January 2006",
		"January 2, 2006",
		"January 02, 2006",
		"2 Jan 2006",
		"Jan 2, 2006",
		"Jan 02, 2006",
		time.RFC3339,
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format("2006-01-02"), true
		}
	}
	return "", false
}

func parseFlexibleTime(s string) (string, bool) {
	if m := time24Re.FindStringSubmatch(s); m != nil {
		h, _ := strconv.Atoi(m[1])
		min, _ := strconv.Atoi(m[2])
		if h >= 0 && h <= 23 && min >= 0 && min <= 59 {
			return fmt.Sprintf("%02d:%02d", h, min), true
		}
		return "", false
	}
	if m := time12Re.FindStringSubmatch(s); m != nil {
		h, _ := strconv.Atoi(m[1])
		min := 0
		if m[2] != "" {
			min, _ = strconv.Atoi(m[2])
		}
		ampm := strings.ToLower(m[3])
		if h < 1 || h > 12 || min < 0 || min > 59 {
			return "", false
		}
		if ampm == "pm" && h != 12 {
			h += 12
		} else if ampm == "am" && h == 12 {
			h = 0
		}
		return fmt.Sprintf("%02d:%02d", h, min), true
	}
	return "", false
}

func parseNumber(val any) (float64, bool) {
	switch v := val.(type) {
	case float64:
		return v, true
	case int:
		return float64(v), true
	case int64:
		return float64(v), true
	case json.Number:
		f, err := v.Float64()
		return f, err == nil
	case string:
		cleaned := strings.TrimSpace(nonDigitRe.ReplaceAllString(v, ""))
		if cleaned == "" {
			return 0, false
		}
		f, err := strconv.ParseFloat(cleaned, 64)
		return f, err == nil
	default:
		return 0, false
	}
}
