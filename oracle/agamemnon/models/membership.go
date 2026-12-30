package models

type Role string

const (
	Owner  Role = "owner"
	Admin  Role = "admin"
	Member Role = "member"
)

func (role Role) Manager() bool   { return role == Owner || role == Admin }
func (role Role) Invitable() bool { return role == Member || role == Admin }

type Membership struct {
	ID   string `json:"id"`
	Role Role   `json:"role"`
}

// Leaving is a separate action. A manager can never edit their own role.
func (actor Membership) CanManage(target Membership, next Role) bool {
	if actor.ID == target.ID || !actor.Role.Manager() {
		return false
	}
	return actor.Role == Owner || (target.Role != Owner && next != Owner)
}
