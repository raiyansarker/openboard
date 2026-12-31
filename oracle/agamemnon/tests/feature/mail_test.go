package feature_test

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	// A digest zone must resolve on a machine that ships no zoneinfo, as a
	// container does not.
	_ "time/tzdata"

	"app/mail/loops"
	"app/mails"
	"app/notices"
	"app/tests"

	"go.laravel.com/httpclienttest"
	"go.laravel.com/laraveltest"
	"go.laravel.com/mail"
	"go.laravel.com/mailtest"
	"go.laravel.com/queuetest"
	"go.laravel.com/str"
)

// publishing builds a client whose deployment published the given designs, on
// top of the four an invitation and a notification need.
func publishing(t *testing.T, extra map[string]string) *laraveltest.Client {
	t.Helper()
	published := map[string]string{
		"LOOPS_API_KEY":                    "loops-key",
		"LOOPS_ORGANIZATION_INVITATION_ID": "organization-invitation",
		"LOOPS_BOARD_INVITATION_ID":        "board-invitation",
		"LOOPS_ACTIVITY_ID":                "activity",
		"LOOPS_ACTIVITY_DIGEST_ID":         "activity-digest",
	}
	for name, id := range extra {
		published[name] = id
	}

	return tests.New(t, laraveltest.Env(published))
}

// mailing builds a client whose deployment publishes every Loops design, so the
// email paths run instead of reporting that delivery is unavailable.
func mailing(t *testing.T) *laraveltest.Client {
	t.Helper()

	return publishing(t, map[string]string{"LOOPS_CARD_ASSIGNMENT_ID": "card-assignment"})
}

// design reads the Loops design and variables a mailable sent, so an assertion
// can check what the recipient's inbox would show.
func design(t *testing.T, email *mail.Email) loops.Template {
	t.Helper()
	template, ok, err := email.Option[loops.Template]()
	if err != nil || !ok {
		t.Fatalf("the email carried no Loops design: %v", err)
	}

	return template
}

// guests reads the guest list as the share dialog sees it.
type guests struct {
	Guests []struct {
		ID        string  `json:"id"`
		Email     string  `json:"email"`
		Delivery  *string `json:"delivery"`
		ExpiresAt int64   `json:"expiresAt"`
	} `json:"guests"`
	MailEnabled bool `json:"mailEnabled"`
}

func TestBoardInvitationEmailsTheGuestALink(t *testing.T) {
	c := mailing(t)
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID + "/guests"

	c.PostJSON(path, payload{"type": "invite", "email": "Hector@Troy.Example", "role": "viewer"}).
		AssertStatus(201).AssertJSON(payload{"mail": "queued"})

	emails.AssertSent(func(m mails.BoardInvitation, email *mail.Email) bool {
		sent := design(t, email)

		return sent.ID == "board-invitation" &&
			email.HasTo("hector@troy.example") &&
			// The link names the invitation, and the deployment origin
			// comes from APP_URL rather than the request.
			sent.Variables["invitationUrl"] == "http://localhost/shared/"+url.PathEscape(m.ID) &&
			sent.Variables["appUrl"] == "http://localhost" &&
			sent.Variables["boardName"] == "Roadmap" &&
			// A retried job repeats the reservation's idempotency key.
			email.ID != ""
	})

	// A synchronous queue means the job already ran, so the guest list can
	// report the outcome rather than leaving the row pending forever.
	list := c.GetJSON(path).AssertOK().JSON[guests]()
	if !list.MailEnabled || len(list.Guests) != 1 || list.Guests[0].Delivery == nil || *list.Guests[0].Delivery != "sent" {
		t.Fatalf("wrong guest list %+v", list)
	}
}

func TestInvitationEmailRespectsTheRecipientCooldown(t *testing.T) {
	c := mailing(t)
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID + "/guests"
	invite := payload{"type": "invite", "email": "hector@troy.example", "role": "viewer"}

	id := c.PostJSON(path, invite).AssertStatus(201).JSON[payload]()["id"].(string)
	c.PostJSON(path, payload{"type": "revoke", "id": id}).AssertOK()
	// Recreating the invitation a second after the first cannot send a second
	// email to the same address, so a manager cannot use it to send mail.
	c.PostJSON(path, invite).AssertStatus(201).AssertJSON(payload{"mail": "limited"})
	emails.AssertSentTimes[mails.BoardInvitation](1)

	// The cooldown is per address, so another guest still receives theirs.
	c.PostJSON(path, payload{"type": "invite", "email": "paris@troy.example", "role": "viewer"}).
		AssertStatus(201).AssertJSON(payload{"mail": "queued"})
	emails.AssertSentTimes[mails.BoardInvitation](2)
}

func TestActivityEmailNeedsConsentAndFollowsBoardMutes(t *testing.T) {
	c := mailing(t)
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, member := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	preferences := "/api/notifications/preferences"
	card := c.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Test"}).
		AssertOK().JSON[frame]().Change.Card
	doc := document(paragraph(mention(member.MemberID, "Hector")))

	// Mentioned without consent: the inbox still records it, the address is
	// never written to.
	saved := c.PostJSON(path, patch(card, payload{"description": doc})).AssertOK().JSON[frame]().Change.Card
	emails.AssertSentTimes[mails.Activity](0)
	peer.GetJSON("/api/notifications?member=" + member.MemberID).AssertJSON(payload{"unread": 1})
	_ = saved

	// Consent turns the next mention into an email.
	peer.PatchJSON(preferences, payload{"key": "mentionEmail", "enabled": true, "confirmedVersion": 1}).AssertNoContent()
	comment := document(paragraph(mention(member.MemberID, "Hector")))
	c.PostJSON(path, payload{"type": "comment.create", "cardId": card.ID, "body": comment}).AssertOK()
	emails.AssertSent(func(m mails.Activity, email *mail.Email) bool {
		sent := design(t, email)

		return email.HasTo("hector@example.org") &&
			sent.ID == "activity" &&
			sent.Variables["action"] == "mentioned you in a comment" &&
			sent.Variables["actorName"] == "Athena" &&
			// The link opens the board at the card and its comments, the
			// same view an inbox row opens.
			sent.Variables["activityUrl"] == "http://localhost/b/"+view.Board.ID+"?card="+card.ID+"&comments=true" &&
			email.ID != ""
	})

	// Muting email on the board withdraws the next one.
	peer.PatchJSON(preferences+"/board", payload{"boardId": view.Board.ID, "muteAssignments": false, "muteEmails": true}).AssertNoContent()
	c.PostJSON(path, payload{"type": "comment.create", "cardId": card.ID, "body": comment}).AssertOK()
	emails.AssertSentTimes[mails.Activity](1)
}

// TestCardAssignmentUsesItsOwnDesign covers the design an assignment has of its
// own, and the fallback a deployment without it keeps: the notification still
// arrives, through the activity design.
func TestCardAssignmentUsesItsOwnDesign(t *testing.T) {
	assigned := func(t *testing.T, c *laraveltest.Client) (*mailtest.Fake, string, string) {
		t.Helper()
		emails := mailtest.New(c)
		signIn(t, c, "Athena")
		team := createTeam(t, c, "Olympus")
		hector, member := join(t, c, team, "Hector", "member")
		hector.PatchJSON("/api/notifications/preferences",
			payload{"key": "assignmentEmail", "enabled": true, "confirmedVersion": 1}).AssertNoContent()
		view := createBoard(t, c, "kanban")
		card := c.PostJSON("/api/boards/"+view.Board.ID, payload{
			"type": "card.create", "listId": view.Lists[0].ID, "title": "Review release notes",
			"assigneeIds": []string{member.MemberID},
		}).AssertOK().JSON[frame]().Change.Card

		return emails, view.Board.ID, card.ID
	}

	emails, board, card := assigned(t, mailing(t))
	emails.AssertSent(func(m mails.CardAssignment, email *mail.Email) bool {
		sent := design(t, email)

		return email.HasTo("hector@example.org") &&
			sent.ID == "card-assignment" &&
			sent.Variables["cardTitle"] == "Review release notes" &&
			sent.Variables["boardName"] == "Roadmap" &&
			sent.Variables["actorName"] == "Athena" &&
			// The button opens the card, the same view an inbox row opens.
			sent.Variables["cardUrl"] == "http://localhost/b/"+board+"?card="+card &&
			sent.Variables["appUrl"] == "http://localhost"
	})
	emails.AssertNotSent[mails.Activity]()

	emails, _, _ = assigned(t, publishing(t, nil))
	emails.AssertSent(func(m mails.Activity, email *mail.Email) bool {
		sent := design(t, email)

		return sent.ID == "activity" && sent.Variables["action"] == "assigned you to a card"
	})
	emails.AssertNotSent[mails.CardAssignment]()
}

func TestDigestZoneHoldsActivityUntilTheCommandSendsIt(t *testing.T) {
	c := mailing(t)
	// Winter in Berlin is UTC+1, so the next local 09:00 is 08:00 UTC.
	c.TravelTo(time.Date(2026, 1, 5, 7, 0, 0, 0, time.UTC))
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, member := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID
	preferences := "/api/notifications/preferences"
	peer.PatchJSON(preferences, payload{"key": "mentionEmail", "enabled": true, "confirmedVersion": 1}).AssertNoContent()
	peer.PatchJSON(preferences+"/digest", payload{"zone": "Europe/Berlin"}).AssertNoContent()
	card := c.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Test"}).
		AssertOK().JSON[frame]().Change.Card
	c.PostJSON(path, patch(card, payload{"description": document(paragraph(mention(member.MemberID, "Hector")))})).AssertOK()

	// The activity waits for the digest instead of arriving now.
	emails.AssertSentTimes[mails.Activity](0)
	c.AssertDatabaseCount("activity_mail", 1)
	c.Command("digests:send").AssertSuccessful()
	emails.AssertSentTimes[mails.ActivityDigest](0)

	c.TravelTo(time.Date(2026, 1, 5, 8, 30, 0, 0, time.UTC))
	c.Command("digests:send").AssertSuccessful()
	emails.AssertSent(func(m mails.ActivityDigest, email *mail.Email) bool {
		sent := design(t, email)

		return email.HasTo("hector@example.org") &&
			sent.ID == "activity-digest" &&
			sent.Variables["appUrl"] == "http://localhost" &&
			len(m.Items) == 1 && m.Items[0].Kind == "description"
	})
	// Consumed before the provider was contacted, so a second run sends
	// nothing.
	c.AssertDatabaseCount("activity_mail", 0)
	c.Command("digests:send").AssertSuccessful()
	emails.AssertSentTimes[mails.ActivityDigest](1)
}

func TestEmailStaysOffWithoutAConfiguredDesign(t *testing.T) {
	c := tests.New(t)
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID + "/guests"

	c.GetJSON(path).AssertOK().AssertJSON(payload{"mailEnabled": false})
	c.PostJSON(path, payload{"type": "invite", "email": "hector@troy.example", "role": "viewer"}).
		AssertStatus(201).AssertJSON(payload{"mail": "disabled"})
	c.PostJSON(path, payload{"type": "resend", "id": str.ULID()}).AssertStatus(503)
	emails.AssertNothingSent()

	// The invitation itself still works: only delivery is off.
	list := c.GetJSON(path).AssertOK().JSON[guests]()
	if len(list.Guests) != 1 || list.Guests[0].Delivery != nil {
		t.Fatalf("unexpected guest list %+v", list)
	}
}

// TestLoopsTransportPostsTheDesignAndTreatsADuplicateAsSent exercises the
// transport itself, which mailtest replaces. It runs the real job against a
// scripted Loops API so the request shape, the idempotency key and the
// duplicate handling are all observed rather than assumed.
func TestLoopsTransportPostsTheDesignAndTreatsADuplicateAsSent(t *testing.T) {
	providers := []struct {
		name   string
		answer httpclienttest.Answer
	}{
		{name: "success", answer: httpclienttest.JSON(payload{"success": true})},
		// A retry after a send that actually landed answers 409.
		{name: "duplicate", answer: httpclienttest.Status(http.StatusConflict)},
	}
	for _, provider := range providers {
		t.Run(provider.name, func(t *testing.T) {
			c := mailing(t)
			api := httpclienttest.New(c).Respond("app.loops.so/api/v1/transactional", provider.answer)
			signIn(t, c, "Athena")
			createTeam(t, c, "Olympus")
			view := createBoard(t, c, "kanban")
			path := "/api/boards/" + view.Board.ID + "/guests"
			c.PostJSON(path, payload{"type": "invite", "email": "hector@troy.example", "role": "viewer"}).
				AssertStatus(201).AssertJSON(payload{"mail": "queued"})

			api.AssertSent(func(request *httpclienttest.Request) bool {
				body := string(request.Body)

				return request.Method == http.MethodPost &&
					request.URL == "https://app.loops.so/api/v1/transactional" &&
					request.Header.Get("Authorization") == "Bearer loops-key" &&
					// A retried job repeats the reservation's key.
					request.Header.Get("Idempotency-Key") != "" &&
					strings.Contains(body, `"transactionalId":"board-invitation"`) &&
					strings.Contains(body, `"email":"hector@troy.example"`) &&
					// An invited person never joins the audience.
					strings.Contains(body, `"addToAudience":false`) &&
					strings.Contains(body, `"invitationUrl":"http://localhost/shared/`)
			})

			list := c.GetJSON(path).AssertOK().JSON[guests]()
			if len(list.Guests) != 1 || list.Guests[0].Delivery == nil || *list.Guests[0].Delivery != "sent" {
				t.Fatalf("a delivered email must show as sent %+v", list)
			}
		})
	}
}

func TestOrganizationInvitationEmailsTheInviterAndReportsDelivery(t *testing.T) {
	c := mailing(t)
	emails := mailtest.New(c)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	path := "/api/organizations/" + team.ID + "/invitations"

	c.PostJSON(path, payload{"email": "hermes@example.org", "role": "member"}).AssertOK()
	emails.AssertSent(func(m mails.OrganizationInvitation, email *mail.Email) bool {
		sent := design(t, email)
		expires, ok := sent.Variables["expiresAt"].(string)

		return ok && sent.ID == "organization-invitation" &&
			email.HasTo("hermes@example.org") &&
			sent.Variables["inviterName"] == "Athena" &&
			sent.Variables["organizationName"] == "Olympus" &&
			sent.Variables["role"] == "member" &&
			// An invitation link names the invitation, and its expiry is
			// stated in UTC so it means one thing everywhere.
			sent.Variables["invitationUrl"] == "http://localhost/invitations/"+url.PathEscape(m.ID) &&
			strings.HasSuffix(expires, " UTC")
	})

	// The people screen reads delivery for the pending invitations it shows.
	c.GetJSON(path + "/mail").AssertOK().AssertJSON(payload{
		"enabled":    true,
		"deliveries": []payload{{"status": "sent"}},
	})

	// A deployment without a design reports email as off rather than failing.
	plain := tests.New(t)
	signIn(t, plain, "Athena")
	other := createTeam(t, plain, "Troy")
	plain.GetJSON("/api/organizations/" + other.ID + "/invitations/mail").AssertOK().
		AssertJSON(payload{"enabled": false, "deliveries": []payload{}})
}

// TestActivityEmailIsNotQueuedWhenTheDeploymentCannotSend covers the switch
// that is on before the deployment has a design. The inbox row is the whole
// notification then, and nothing waits on a queue that could only fail.
func TestActivityEmailIsNotQueuedWhenTheDeploymentCannotSend(t *testing.T) {
	c := tests.New(t)
	queued := queuetest.New(c)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, member := join(t, c, team, "Hector", "member")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID

	peer.GetJSON("/api/notifications/preferences").AssertOK().
		AssertJSON(payload{"available": false, "digestAvailable": false, "emailVerified": true})
	peer.PatchJSON("/api/notifications/preferences", payload{"key": "mentionEmail", "enabled": true, "confirmedVersion": 1}).AssertNoContent()
	// A digest needs a design of its own, so the screen refuses the zone.
	peer.PatchJSON("/api/notifications/preferences/digest", payload{"zone": "Europe/Berlin"}).AssertStatus(503)

	card := c.PostJSON(path, payload{"type": "card.create", "listId": view.Lists[0].ID, "title": "Test"}).
		AssertOK().JSON[frame]().Change.Card
	c.PostJSON(path, payload{"type": "comment.create", "cardId": card.ID, "body": document(paragraph(mention(member.MemberID, "Hector")))}).
		AssertOK()

	// The mention reaches the inbox, which is all this deployment promises.
	peer.GetJSON("/api/notifications?member=" + member.MemberID).AssertJSON(payload{"unread": 1})
	queued.AssertNothingPushed()
	c.AssertDatabaseCount("activity_mail", 0)
}

// TestQueuedEmailSendsThroughTheQueueWorker follows one invitation from the
// request to the worker: the job waits in the database, the worker reads it
// back, and the Loops request the worker makes is what the guest list reports.
// The other tests dispatch on the sync connection, so only this one proves the
// stored payload, the worker and the retry options fit together.
func TestQueuedEmailSendsThroughTheQueueWorker(t *testing.T) {
	c := tests.New(t, laraveltest.Queue("database"), laraveltest.Env(map[string]string{
		"LOOPS_API_KEY":             "loops-key",
		"LOOPS_BOARD_INVITATION_ID": "board-invitation",
	}))
	api := httpclienttest.New(c).Respond("app.loops.so/api/v1/transactional", httpclienttest.JSON(payload{"success": true}))
	signIn(t, c, "Athena")
	createTeam(t, c, "Olympus")
	view := createBoard(t, c, "kanban")
	path := "/api/boards/" + view.Board.ID + "/guests"

	c.PostJSON(path, payload{"type": "invite", "email": "hector@troy.example", "role": "viewer"}).
		AssertStatus(201).AssertJSON(payload{"mail": "queued"})
	// The request only reserved the attempt: sending belongs to the worker.
	c.AssertDatabaseCount("jobs", 1)
	delivery := func() string {
		list := c.GetJSON(path).AssertOK().JSON[guests]()
		if len(list.Guests) != 1 || list.Guests[0].Delivery == nil {
			t.Fatalf("unexpected guest list %+v", list)
		}

		return *list.Guests[0].Delivery
	}
	if state := delivery(); state != "queued" {
		t.Fatalf("an unsent job must show as queued, got %q", state)
	}

	c.Command("queue:work --stop-when-empty").AssertSuccessful()
	c.AssertDatabaseCount("jobs", 0)
	api.AssertSent(func(request *httpclienttest.Request) bool {
		body := string(request.Body)

		return request.Method == http.MethodPost &&
			request.URL == "https://app.loops.so/api/v1/transactional" &&
			request.Header.Get("Authorization") == "Bearer loops-key" &&
			request.Header.Get("Idempotency-Key") != "" &&
			strings.Contains(body, `"transactionalId":"board-invitation"`) &&
			strings.Contains(body, `"email":"hector@troy.example"`)
	})
	if state := delivery(); state != "sent" {
		t.Fatalf("the worker's send must show as sent, got %q", state)
	}
}

// TestMailTestCommandNamesWhatIsMissingAndThenSends covers the check an operator
// runs after pasting a key: the command says which setting is empty, and once
// the design is configured it sends through the same mailer the notifications
// use, so one real email proves the deployment.
func TestMailTestCommandNamesWhatIsMissingAndThenSends(t *testing.T) {
	plain := tests.New(t)
	plain.Command("mail:test hector@troy.example").AssertFailed().
		AssertErrorOutputContains("LOOPS_API_KEY is empty")

	c := mailing(t)
	emails := mailtest.New(c)
	c.Command("mail:test hector@troy.example").AssertSuccessful().
		AssertErrorOutputContains("Loops accepted the test email for hector@troy.example")
	emails.AssertSent(func(m mails.Activity, email *mail.Email) bool {
		sent := design(t, email)

		return email.HasTo("hector@troy.example") &&
			sent.ID == "activity" &&
			m.Kind == notices.Card &&
			// A link in the test email points at the real origin, so a
			// deployment whose APP_URL is wrong fails here rather than in an
			// invitation.
			sent.Variables["appUrl"] == "http://localhost"
	})
}
