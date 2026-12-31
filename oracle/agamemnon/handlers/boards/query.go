package boards

import (
	"net/url"

	"go.laravel.com/web"
)

// Laravel drops malformed optional fields. An explicitly supplied guard or
// cursor must never silently turn into an unguarded or first-page request.
func optionalQuery[T any](r *web.Request, key string, decoded *T) bool {
	values, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return false
	}
	if len(values[key]) == 0 {
		return decoded == nil
	}
	return len(values[key]) == 1 && decoded != nil
}
