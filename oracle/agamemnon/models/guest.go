package models

type GuestRole string

const (
	Viewer GuestRole = "viewer"
	Editor GuestRole = "editor"
)

func (r GuestRole) Valid() bool { return r == Viewer || r == Editor }

type BoardGuest struct {
	ID        string    `json:"id"`
	BoardID   string    `json:"-"`
	UserID    *string   `json:"-"`
	Email     string    `json:"email"`
	Role      GuestRole `json:"role"`
	ExpiresAt int64     `json:"expiresAt"`
	Accepted  bool      `json:"accepted"`
}
