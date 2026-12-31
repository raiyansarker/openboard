package commands

import (
	"context"
	"errors"
	"net/mail"
	"strings"

	laravel "go.laravel.com"
	"go.laravel.com/console"
	frameworkmail "go.laravel.com/mail"

	"app/mailer"
	"app/mails"
	"app/notices"
	"app/services"
)

// MailTest sends one email through the design the notification mail uses, so an
// operator can confirm a deployment's key, design and origin without inviting a
// person and waiting for them to report an inbox.
type MailTest struct{}

func (*MailTest) Name() string { return "mail:test" }
func (*MailTest) Description() string {
	return "Send a test email through the Loops activity design"
}

func (*MailTest) Arguments() []laravel.Argument {
	return []laravel.Argument{
		{Name: "address", Description: "The address that receives the test email", Required: true},
	}
}

func (*MailTest) Run(ctx context.Context, c *console.Console) error {
	to := strings.TrimSpace(c.Args[0])
	if _, err := mail.ParseAddress(to); err != nil {
		return errors.New("mail:test: " + to + " is not an email address")
	}
	settings := services.From(ctx).Mail
	if !settings.Available() {
		// Name the setting, so a deployment that looks configured is not
		// debugged by sending.
		return errors.New("mail:test: activity email is off, " + gaps(settings))
	}
	message, ok := settings.Activity(mails.Activity{
		To:        to,
		ActorName: "Open Board",
		Kind:      notices.Card,
		BoardID:   "test",
		BoardName: "Test board",
		Title:     "Test card",
	})
	if !ok {
		return errors.New("mail:test: this deployment has no Loops design for activity email")
	}
	// Sent rather than queued: the person running the check wants the
	// provider's answer now, including a rejected design or a disabled key.
	if err := frameworkmail.Use(mailer.Name).To(frameworkmail.Addr(to)).Send(ctx, message); err != nil {
		return err
	}
	c.Success("Loops accepted the test email for " + to + ".")

	return nil
}

// gaps names what keeps activity email off. The two reasons a deployment
// controls are the key and the origin; what remains is the design and the pause.
func gaps(settings *mailer.Mail) string {
	var missing []string
	if settings.Key() == "" {
		missing = append(missing, "LOOPS_API_KEY is empty")
	}
	if settings.Origin() == "" {
		missing = append(missing, "APP_URL is not an https address or a loopback http one")
	}
	if len(missing) == 0 {
		return "so LOOPS_ACTIVITY_ID must name a published design and LOOPS_DISABLED must not be true"
	}

	return "because " + strings.Join(missing, " and ")
}
