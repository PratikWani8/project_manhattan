package utils

import "strings"

var forbiddenKeys = map[string]bool{
	"__proto__":   true,
	"constructor": true,
	"prototype":   true,
}

// StripUnsafeKeys recursively removes MongoDB operator keys ($...), dotted keys,
// and prototype-pollution keys from decoded JSON structures.
func StripUnsafeKeys(value any) any {
	switch v := value.(type) {
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			out[i] = StripUnsafeKeys(item)
		}
		return out
	case map[string]any:
		clean := make(map[string]any, len(v))
		for k, val := range v {
			if strings.HasPrefix(k, "$") || strings.Contains(k, ".") || forbiddenKeys[k] {
				continue
			}
			clean[k] = StripUnsafeKeys(val)
		}
		return clean
	default:
		return value
	}
}

func HasUnsafeQueryKey(key string) bool {
	return strings.HasPrefix(key, "$") ||
		strings.Contains(key, "[") ||
		strings.Contains(key, "]") ||
		strings.Contains(key, ".") ||
		forbiddenKeys[key]
}
