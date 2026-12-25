package handlers

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/utils"
	agentv1 "threeshots-backend/proto/agentv1"
)

type DocumentHandler struct {
	agentClient agentclient.Client
}

func NewDocumentHandler(agentClient agentclient.Client) *DocumentHandler {
	return &DocumentHandler{agentClient: agentClient}
}

func (h *DocumentHandler) ExtractDocumentData(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, services.MaxUploadRequestBytes)

	form, err := c.MultipartForm()
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "too large") {
			utils.JSONError(c, http.StatusRequestEntityTooLarge, "Uploaded files exceed the 25 MB total request limit.")
			return
		}
		utils.BadRequest(c, "Expected multipart/form-data with one or more files in the 'files' field.")
		return
	}
	defer func() { _ = form.RemoveAll() }()

	files := form.File["files"]
	if len(files) == 0 {
		utils.BadRequest(c, "Please upload at least one PDF, DOCX, JPG, or PNG document.")
		return
	}
	if len(files) > services.MaxDocumentFiles {
		utils.BadRequest(c, "Maximum 5 documents can be processed per request.")
		return
	}

	// Optional dynamic field schema override from frontend so future form fields work automatically
	schema := services.DefaultEventFieldSchema()
	if rawSchemas := form.Value["fieldSchema"]; len(rawSchemas) > 0 && strings.TrimSpace(rawSchemas[0]) != "" {
		var custom []services.EventFieldDescriptor
		if err := json.Unmarshal([]byte(rawSchemas[0]), &custom); err == nil && len(custom) > 0 {
			schema = custom
		}
	}
	schemaBytes, err := json.Marshal(schema)
	if err != nil {
		utils.InternalError(c, false, err)
		return
	}

	var protoDocs []*agentv1.ExtractedDocumentInput
	var docMetas []services.DocumentProcessMeta
	var warnings []string

	for _, fh := range files {
		if fh.Size > services.MaxDocumentSizeBytes {
			docMetas = append(docMetas, services.DocumentProcessMeta{
				Filename:  fh.Filename,
				SizeBytes: fh.Size,
				Status:    "error",
				Error:     "File exceeds maximum size limit of 10 MB",
			})
			warnings = append(warnings, "'"+fh.Filename+"' exceeded the 10 MB file size limit and was skipped.")
			continue
		}

		f, err := fh.Open()
		if err != nil {
			docMetas = append(docMetas, services.DocumentProcessMeta{
				Filename:  fh.Filename,
				SizeBytes: fh.Size,
				Status:    "error",
				Error:     "Failed to open uploaded file",
			})
			continue
		}
		data, readErr := io.ReadAll(io.LimitReader(f, services.MaxDocumentSizeBytes+1))
		_ = f.Close()
		if readErr != nil {
			docMetas = append(docMetas, services.DocumentProcessMeta{
				Filename:  fh.Filename,
				SizeBytes: fh.Size,
				Status:    "error",
				Error:     "Failed to read uploaded file",
			})
			continue
		}

		protoDoc, meta, docWarnings := services.ProcessUploadedDocument(c.Request.Context(), fh.Filename, data)
		docMetas = append(docMetas, meta)
		warnings = append(warnings, docWarnings...)
		if protoDoc != nil && (protoDoc.ExtractedText != "" || protoDoc.ImageDataUrl != "") {
			protoDocs = append(protoDocs, protoDoc)
		}
	}

	if len(protoDocs) == 0 {
		// Return clear 422 with per-document diagnostics rather than fabricating data
		c.JSON(http.StatusUnprocessableEntity, gin.H{
			"success":   false,
			"error":     "No readable event documents could be processed.",
			"documents": docMetas,
			"warnings":  warnings,
		})
		return
	}

	if h.agentClient == nil {
		utils.JSONError(c, http.StatusServiceUnavailable, "AI extraction runtime is currently unavailable.")
		return
	}

	resp, err := h.agentClient.ExtractDocumentData(c.Request.Context(), &agentv1.ExtractDocumentDataRequest{
		Documents:       protoDocs,
		FieldSchemaJson: string(schemaBytes),
	})
	if err != nil {
		utils.JSONError(c, http.StatusBadGateway, "AI document extraction failed: "+err.Error())
		return
	}

	warnings = append(warnings, resp.Warnings...)

	// Merge OCR & provider metadata returned from Rust runtime (Cloudflare Vision + Groq text)
	ocrMetaByFile := make(map[string]map[string]any)
	var providers map[string]any
	for _, raw := range resp.DocumentTextsJson {
		var m map[string]any
		if err := json.Unmarshal([]byte(raw), &m); err == nil {
			if isSummary, ok := m["_providerSummary"].(bool); ok && isSummary {
				delete(m, "_providerSummary")
				providers = m
				continue
			}
			if name, ok := m["filename"].(string); ok {
				ocrMetaByFile[name] = m
			}
		}
	}
	for i := range docMetas {
		if m, ok := ocrMetaByFile[docMetas[i].Filename]; ok {
			if tl, ok := m["textLength"].(float64); ok && int(tl) > 0 {
				docMetas[i].TextLength = int(tl)
				if docMetas[i].Status == "ocr_pending" {
					docMetas[i].Status = "ocr_completed"
				}
			}
			if verr, ok := m["visionError"].(string); ok && verr != "" {
				docMetas[i].Status = "error"
				docMetas[i].Error = verr
			}
			if vm, ok := m["visionModel"].(string); ok && vm != "" {
				docMetas[i].ExtractionMode = "cloudflare_vision"
			}
		}
	}

	var rawExtracted map[string]services.ExtractedField
	if err := json.Unmarshal([]byte(resp.ExtractedDataJson), &rawExtracted); err != nil {
		rawExtracted = map[string]services.ExtractedField{}
		warnings = append(warnings, "AI returned malformed extraction JSON; no fields were auto-filled.")
	}

	normalized, summary, normWarnings := services.NormalizeAndValidateExtractedData(schema, rawExtracted)
	warnings = append(warnings, normWarnings...)

	c.JSON(http.StatusOK, gin.H{
		"success":           true,
		"documents":         docMetas,
		"documentSources":   docMetas,
		"extractedData":     normalized,
		"summary":           summary,
		"extractionSummary": summary,
		"providers":         providers,
		"warnings":          warnings,
	})
}
