package utils

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func JSONError(c *gin.Context, status int, msg string, details ...any) {
	body := gin.H{"error": msg}
	if len(details) > 0 && details[0] != nil {
		body["details"] = details[0]
	}
	c.AbortWithStatusJSON(status, body)
}

func BadRequest(c *gin.Context, msg string, details ...any) {
	JSONError(c, http.StatusBadRequest, msg, details...)
}

func Unauthorized(c *gin.Context, msg string) {
	JSONError(c, http.StatusUnauthorized, msg)
}

func Forbidden(c *gin.Context, msg string) {
	JSONError(c, http.StatusForbidden, msg)
}

func NotFound(c *gin.Context, msg string) {
	JSONError(c, http.StatusNotFound, msg)
}

func Conflict(c *gin.Context, msg string) {
	JSONError(c, http.StatusConflict, msg)
}

func InternalError(c *gin.Context, isProd bool, err error) {
	msg := "Internal server error"
	if !isProd && err != nil {
		msg = err.Error()
	}
	JSONError(c, http.StatusInternalServerError, msg)
}
