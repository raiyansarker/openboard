package models

type Role string

const (
	Owner  Role = "owner"
	Admin  Role = "admin"
	Member Role = "member"
)

func (role Role) Valid() bool { return role == Owner || role == Admin || role == Member }

// UserID and OrganizationID bind an ability to its scope. They come from
// the authenticated membership query and are never supplied by a form.
type Membership struct {
	ID             string `json:"id"`
	Role           Role   `json:"role"`
	UserID         string `json:"-"`
	OrganizationID string `json:"-"`
}

func (role Role) Manager() bool { return role == Owner || role == Admin }
