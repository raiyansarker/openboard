// Package mailer decides whether Open Board can send an email and what an
// email says.
//
// Every transactional email is a published Loops design, so a kind is
// available only when the deployment names its transactional ID, its API key,
// and a usable origin. A deployment without them stays usable: the invitation
// link and the inbox still work, and the settings screen reports email as
// unavailable instead of offering switches that fail.
package mailer

import (
	"net/url"
	"strings"

	"app/mails"
	"go.laravel.com/config"
)

// Name is the mailer that delivers through Loops. Sending names it explicitly,
// so selecting another default for other mail never silently changes how these
// emails leave the application.
const Name = "loops"

// Mail holds the deployment's email configuration.
type Mail struct {
	// key is the Loops API key.
	key string
	// disabled turns off every send without removing the configuration, for a
	// deployment that must pause email.
	disabled bool
	// origin is the deployment URL that links in an email point at. It comes
	// from APP_URL, never from a request header, so a caller cannot steer a
	// link at another host.
	origin string
	// templates holds the published transactional IDs per email.
	templates templates
}

type templates struct {
	organizationInvitation string
	boardInvitation        string
	activity               string
	cardAssignment         string
	digest                 string
}

// New reads the email configuration from the environment.
func New(env *config.Env, cfg *config.Config) *Mail {
	mail := &Mail{
		key:      strings.TrimSpace(env.String("LOOPS_API_KEY")),
		disabled: strings.EqualFold(strings.TrimSpace(env.String("LOOPS_DISABLED")), "true"),
		origin:   cfg.App.URL,
		templates: templates{
			organizationInvitation: strings.TrimSpace(env.String("LOOPS_ORGANIZATION_INVITATION_ID")),
			boardInvitation:        strings.TrimSpace(env.String("LOOPS_BOARD_INVITATION_ID")),
			activity:               strings.TrimSpace(env.String("LOOPS_ACTIVITY_ID")),
			cardAssignment:         strings.TrimSpace(env.String("LOOPS_CARD_ASSIGNMENT_ID")),
			digest:                 strings.TrimSpace(env.String("LOOPS_ACTIVITY_DIGEST_ID")),
		},
	}
	if !originUsable(mail.origin) {
		mail.origin = ""
	}

	return mail
}

// originUsable reports whether an email may link to origin. A test deployment
// may use a loopback http URL; anything else has to be https, because a link
// in an inbox travels over networks the application doesn't control.
func originUsable(origin string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" || parsed.User != nil {
		return false
	}
	if parsed.Scheme == "https" {
		return true
	}

	return parsed.Scheme == "http" && isLoopback(parsed.Hostname())
}

func isLoopback(host string) bool {
	switch host {
	case "localhost", "127.0.0.1", "::1":
		return true
	}

	return strings.HasSuffix(host, ".localhost")
}

// ready reports whether an email of this kind can be sent: configured, enabled,
// and with a usable origin.
func (m *Mail) ready(template string) bool {
	return m != nil && !m.disabled && m.key != "" && template != "" && m.origin != ""
}

// Available reports whether activity email is configured, which is what the
// notification settings screen offers.
func (m *Mail) Available() bool {
	return m != nil && m.ready(m.templates.activity)
}

// DigestAvailable reports whether the daily digest is configured.
func (m *Mail) DigestAvailable() bool {
	return m != nil && m.ready(m.templates.digest)
}

// OrganizationConfigured reports whether organization invitations can be sent.
func (m *Mail) OrganizationConfigured() bool {
	return m != nil && m.ready(m.templates.organizationInvitation)
}

// BoardConfigured reports whether board invitations can be sent.
func (m *Mail) BoardConfigured() bool {
	return m != nil && m.ready(m.templates.boardInvitation)
}

// Origin is the deployment URL that links in an email point at, or an empty
// string when the configured URL is unusable.
func (m *Mail) Origin() string {
	if m == nil {
		return ""
	}

	return m.origin
}

// Key is the Loops API key, or an empty string when none is configured.
func (m *Mail) Key() string {
	if m == nil {
		return ""
	}

	return m.key
}

// OrganizationInvitation completes an organization invitation, and reports
// whether the deployment can send it.
func (m *Mail) OrganizationInvitation(invitation mails.OrganizationInvitation) (mails.OrganizationInvitation, bool) {
	if m == nil || !m.ready(m.templates.organizationInvitation) {
		return invitation, false
	}
	invitation.AppURL = m.origin
	invitation.TemplateID = m.templates.organizationInvitation

	return invitation, true
}

// BoardInvitation completes a board invitation, and reports whether the
// deployment can send it.
func (m *Mail) BoardInvitation(invitation mails.BoardInvitation) (mails.BoardInvitation, bool) {
	if m == nil || !m.ready(m.templates.boardInvitation) {
		return invitation, false
	}
	invitation.AppURL = m.origin
	invitation.TemplateID = m.templates.boardInvitation

	return invitation, true
}

// Activity completes one activity email, and reports whether the deployment
// can send it.
func (m *Mail) Activity(notice mails.Activity) (mails.Activity, bool) {
	if m == nil || !m.ready(m.templates.activity) || notice.Kind.Action() == "" {
		return notice, false
	}
	notice.AppURL = m.origin
	notice.TemplateID = m.templates.activity

	return notice, true
}

// CardAssignment completes an assignment email, and reports whether this
// deployment published a design of its own for one. A deployment without it
// sends assignments through [Mail.Activity], so the notification still arrives.
func (m *Mail) CardAssignment(assignment mails.CardAssignment) (mails.CardAssignment, bool) {
	if m == nil || !m.ready(m.templates.cardAssignment) {
		return assignment, false
	}
	assignment.AppURL = m.origin
	assignment.TemplateID = m.templates.cardAssignment

	return assignment, true
}

// Digest completes one daily digest, and reports whether the deployment can
// send it.
func (m *Mail) Digest(summary mails.ActivityDigest) (mails.ActivityDigest, bool) {
	if m == nil || !m.ready(m.templates.digest) {
		return summary, false
	}
	summary.AppURL = m.origin
	summary.TemplateID = m.templates.digest

	return summary, true
}
