// Package loops provides a [mail.Transport] that delivers email through the
// Loops transactional API, along with the [Template] option that names the
// design Loops renders.
//
// Open Board keeps its email designs in Loops, so a mailable here describes the
// values a template displays rather than the markup itself:
//
//	mail.Message{
//		Subject: "Athena invited you to Acme",
//		Options: []mail.TransportOption{loops.Template{ID: id, Variables: vars}},
//	}
package loops

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"strings"
	"time"

	"go.laravel.com/httpclient"
	"go.laravel.com/mail"
)

// Template renders an email using a Loops-hosted design instead of a local
// View or Text body. Setting Template alongside View, HTML, or Text returns an
// error during send, because the design supplies the body.
type Template struct {
	// ID is the transactional ID of the published Loops email.
	ID string `json:"id"`
	// Variables supplies the values the design reads through {data.*}.
	Variables map[string]any `json:"variables,omitempty"`
}

// TransportOption returns "loops.template" so [Template] implements
// [mail.TransportOption].
func (Template) TransportOption() string { return "loops.template" }

// Transport implements [mail.Transport] using the Loops POST
// /api/v1/transactional endpoint.
type Transport struct {
	// Key is the Loops API key, from LOOPS_API_KEY.
	Key string
	// Endpoint overrides the Loops API base URL. Empty defaults to
	// "https://app.loops.so".
	Endpoint string
}

// Send delivers email through Loops using email.ID as the Idempotency-Key
// header, so a retried job cannot send the same message twice. It sends with
// the application's HTTP client from ctx, so the request appears in traces and
// httpclienttest fakes answer it.
//
// A recipient who already received this email answers HTTP 409, which counts as
// success. Every other non-2xx response returns a [*mail.RejectedError] whose
// message holds only the status: a provider response can repeat the recipient
// address and the request body.
func (t *Transport) Send(ctx context.Context, email *mail.Email) error {
	if t.Key == "" {
		return errors.New("loops: the mailer has no API key: set LOOPS_API_KEY")
	}
	template, ok, err := email.Option[Template]()
	if err != nil {
		return err
	}
	if !ok || template.ID == "" {
		return errors.New("loops: the email has no loops.Template option, so Loops has no design to render")
	}
	if len(email.To) != 1 {
		return fmt.Errorf("loops: a transactional email has one recipient, so the message can't have %d", len(email.To))
	}

	data, err := json.Marshal(payload{
		Email:           email.To[0].Email,
		TransactionalID: template.ID,
		// An invited person hasn't subscribed to the audience, so a
		// transactional email must not add them to it.
		AddToAudience: false,
		DataVariables: template.Variables,
	})
	if err != nil {
		return err
	}

	endpoint := strings.TrimRight(base(t.Endpoint), "/")
	res, err := httpclient.Token(t.Key).
		Header("Idempotency-Key", email.ID).
		Timeout(30*time.Second).
		Body(data, "application/json").
		Post(ctx, endpoint+"/api/v1/transactional")
	if err != nil {
		return fmt.Errorf("loops: couldn't send the email: %w", err)
	}
	if res.Status == 409 {
		return nil
	}
	if !res.Successful() {
		return &mail.RejectedError{
			Provider: "Loops",
			Status:   res.Status,
			Err:      fmt.Errorf("loops: Loops rejected the email with HTTP %d", res.Status),
		}
	}

	return nil
}

func base(configured string) string {
	if configured = strings.TrimSpace(configured); configured != "" {
		return configured
	}

	return "https://app.loops.so"
}

type payload struct {
	Email           string         `json:"email"`
	TransactionalID string         `json:"transactionalId"`
	AddToAudience   bool           `json:"addToAudience"`
	DataVariables   map[string]any `json:"dataVariables,omitempty"`
}
