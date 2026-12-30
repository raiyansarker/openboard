package mails

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/mail"
)

// OrganizationInvitation asks someone to join an organization. The Loops
// design is emails/organization-invitation.lmx.
type OrganizationInvitation struct {
	// To is the invited address.
	To string
	// AppURL is the deployment origin, used for the template's footer links.
	// It comes from APP_URL, never from a request header.
	AppURL string
	// TemplateID is the published Loops transactional ID.
	TemplateID string

	// ID is the invitation key that appears in the link.
	ID string
	// InviterName, OrganizationName, and Role are what the design displays.
	InviterName      string
	OrganizationName string
	Role             string
	ExpiresAt        time.Time
}

// Build returns the message for this invitation.
func (m OrganizationInvitation) Build(context.Context) mail.Message {
	return mail.Message{
		Subject: fmt.Sprintf("%s invited you to %s", display(m.InviterName, "A teammate"), display(m.OrganizationName, "their team")),
		Options: template(m.TemplateID, map[string]any{
			"inviterName":      display(m.InviterName, "A teammate"),
			"organizationName": display(m.OrganizationName, "your team"),
			"appUrl":           origin(m.AppURL),
			"role":             m.Role,
			"expiresAt":        expires(m.ExpiresAt),
			"invitationUrl":    link(m.AppURL, "/invitations/", m.ID),
		}),
	}
}

// BoardInvitation asks a guest to view or edit one board. The Loops design is
// emails/board-invitation.lmx.
type BoardInvitation struct {
	To         string
	AppURL     string
	TemplateID string

	// ID is the grant key that appears in the link.
	ID               string
	InviterName      string
	OrganizationName string
	BoardName        string
	Role             string
	ExpiresAt        time.Time
}

// Build returns the message for this invitation.
func (m BoardInvitation) Build(context.Context) mail.Message {
	return mail.Message{
		Subject: fmt.Sprintf("%s shared %s with you", display(m.InviterName, "A teammate"), display(m.BoardName, "a board")),
		Options: template(m.TemplateID, map[string]any{
			"inviterName":      display(m.InviterName, "A teammate"),
			"organizationName": display(m.OrganizationName, "your team"),
			"boardName":        display(m.BoardName, "a board"),
			"appUrl":           origin(m.AppURL),
			"role":             m.Role,
			"expiresAt":        expires(m.ExpiresAt),
			"invitationUrl":    link(m.AppURL, "/shared/", m.ID),
		}),
	}
}
