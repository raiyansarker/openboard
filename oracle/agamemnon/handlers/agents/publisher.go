package agents

import (
	"crypto/ed25519"
	"encoding/base64"
	"time"

	"app/services"
	"github.com/golang-jwt/jwt/v5"
	"go.laravel.com/web"
)

// A publisher signs a single desktop connection attempt. Binding PKCE prevents
// a copied software statement from attesting to another client's verifier.
type statement struct {
	jwt.RegisteredClaims
	Name      string   `json:"client_name"`
	Redirects []string `json:"redirect_uris"`
	Challenge string   `json:"code_challenge"`
}

func verifyPublisher(r *web.Request, raw, name, redirect string) (statement, bool) {
	var claims statement
	s := services.From(r)
	if raw == "" {
		return claims, !s.RequirePublisher
	}
	if len(raw) > 4096 {
		return claims, false
	}
	token, err := jwt.ParseWithClaims(raw, &claims, func(token *jwt.Token) (any, error) {
		key, err := base64.RawURLEncoding.Strict().DecodeString(s.Publishers[claims.Issuer])
		if err != nil || len(key) != ed25519.PublicKeySize || !namePattern.MatchString(claims.Issuer) || token.Header["crit"] != nil {
			return nil, errGrant
		}
		return ed25519.PublicKey(key), nil
	}, jwt.WithValidMethods([]string{"EdDSA"}), jwt.WithAudience(origin(r)), jwt.WithExpirationRequired(), jwt.WithIssuedAt(), jwt.WithStrictDecoding())
	if err != nil || !token.Valid || claims.IssuedAt == nil || claims.ExpiresAt.Sub(claims.IssuedAt.Time) > 5*time.Minute ||
		claims.Name != name || len(claims.Redirects) != 1 || claims.Redirects[0] != redirect || !validChallenge(claims.Challenge) {
		return claims, false
	}
	return claims, true
}

func validChallenge(value string) bool {
	b, err := base64.RawURLEncoding.Strict().DecodeString(value)
	return len(value) == 43 && err == nil && len(b) == 32
}

// Resolve trust against the current operator configuration on every use.
type registration struct {
	Name         string
	Publisher    string `json:"publisher,omitempty"`
	PublisherKey string `json:"-"`
}

func (c registration) trusted(r *web.Request) bool {
	s := services.From(r)
	if c.Publisher == "" {
		return !s.RequirePublisher
	}
	return c.PublisherKey != "" && s.Publishers[c.Publisher] == c.PublisherKey
}
