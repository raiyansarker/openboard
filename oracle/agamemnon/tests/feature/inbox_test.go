package feature_test

import (
	"app/tests"
	"fmt"
	"go.laravel.com/db"
	"go.laravel.com/str"
	"testing"
)

type inboxResult struct {
	Items []struct {
		ID        string `json:"id"`
		Kind      string `json:"kind"`
		Actor     string `json:"actor"`
		CreatedAt int64  `json:"createdAt"`
		ReadAt    *int64 `json:"readAt"`
	} `json:"items"`
	HasMore bool `json:"hasMore"`
	Unread  int  `json:"unread"`
}

func TestInboxPaginationReadStateAndWorkspaceSwitch(t *testing.T) {
	owner := tests.New(t)
	signIn(t, owner, "Athena")
	team := createTeam(t, owner, "Olympus")
	peer, member := join(t, owner, team, "Hector", "member")
	board := createBoard(t, owner, "kanban").Board.ID
	for i := 0; i < 27; i++ {
		if _, err := db.Exec(owner.Context(), `INSERT INTO notifications(id,recipient_id,board_id,actor_name,kind,created_at)
   VALUES (?,?,?,'Athena','board',?)`, str.ULID(), member.MemberID, board, 1000+i/26); err != nil {
			t.Fatal(err)
		}
	}
	path := "/api/notifications?member=" + member.MemberID
	unread := "/api/notifications/unread?member=" + member.MemberID
	mark := "/api/notifications/read"
	owner.GetJSON(path).AssertStatus(409)
	owner.GetJSON(unread).AssertStatus(409)
	peer.GetJSON(unread).AssertOK().AssertJSON(27)
	for _, suffix := range []string{"&before=bad", "&before=1", "&beforeId=" + board, "&unreadOnly=bad", "&member=" + team.MemberID} {
		peer.GetJSON(path + suffix).AssertStatus(400)
	}
	first := peer.GetJSON(path + "&unreadOnly=true").AssertOK().JSON[inboxResult]()
	if !first.HasMore || len(first.Items) != 25 || first.Unread != 27 || first.Items[0].CreatedAt != 1001 {
		t.Fatalf("bad first page %+v", first)
	}
	last := first.Items[24]
	next := peer.GetJSON(path + fmt.Sprintf("&before=%d&beforeId=%s", last.CreatedAt, last.ID)).AssertOK().JSON[inboxResult]()
	if next.HasMore || len(next.Items) != 2 || next.Items[0].ID >= last.ID {
		t.Fatalf("bad next page %+v", next)
	}
	selection := payload{"member": member.MemberID, "ids": []string{first.Items[0].ID}, "read": true}
	owner.PostJSON(mark, selection).AssertStatus(409)
	owner.PostJSON(mark, payload{"member": team.MemberID, "ids": selection["ids"], "read": true}).AssertNoContent()
	peer.GetJSON(unread).AssertJSON(27)
	peer.PostJSON(mark, selection).AssertNoContent()
	peer.GetJSON(unread).AssertJSON(26)
	selection["read"] = false
	peer.PostJSON(mark, selection).AssertNoContent()
	peer.PostJSON(mark, payload{"member": member.MemberID, "through": 1000}).AssertNoContent()
	peer.GetJSON(path+"&unreadOnly=true").AssertOK().AssertJSONCount("items", 1).AssertJSON(payload{"unread": 1})
	peer.PostJSON(mark, payload{"member": member.MemberID, "through": 1001, "ids": selection["ids"]}).AssertStatus(400)
	peer.PostJSON(mark, payload{"member": member.MemberID, "read": true, "ids": []string{}}).AssertStatus(400)
	createTeam(t, peer, "Troy")
	peer.GetJSON(path).AssertStatus(409)
	peer.PostJSON(mark, selection).AssertStatus(409)
}

func TestNotificationSettingsArePersonalAndBoardScoped(t *testing.T) {
	c := tests.New(t)
	signIn(t, c, "Athena")
	team := createTeam(t, c, "Olympus")
	peer, _ := join(t, c, team, "Hector", "member")
	board := createBoard(t, c, "kanban").Board.ID
	path := "/api/notifications/preferences"
	c.GetJSON(path).AssertOK().AssertJSON(payload{"preferences": payload{"assignmentsInApp": true}, "available": false, "digestAvailable": false, "emailVerified": true})
	c.PatchJSON(path, payload{"key": "assignmentsInApp", "enabled": false}).AssertNoContent()
	c.PatchJSON(path, payload{"key": "assignmentEmail", "enabled": true}).AssertStatus(503)
	c.PatchJSON(path+"/digest", payload{"zone": "Asia/Dhaka"}).AssertStatus(503)
	c.PatchJSON(path, payload{"key": "bad", "enabled": false}).AssertStatus(400)
	mute := payload{"boardId": board, "muteAssignments": true, "muteEmails": false}
	c.PatchJSON(path+"/board", mute).AssertNoContent()
	c.GetJSON(path).AssertOK().AssertJSON(payload{"preferences": payload{"assignmentsInApp": false}, "boardOptions": []payload{{"id": board, "muteAssignments": true}}})
	peer.GetJSON(path).AssertOK().AssertJSON(payload{"preferences": payload{"assignmentsInApp": true}, "boardOptions": []payload{{"id": board, "muteAssignments": false}}})
	mute["muteAssignments"] = false
	c.PatchJSON(path+"/board", mute).AssertNoContent()
	c.AssertDatabaseCount("board_notification_settings", 0)
	createTeam(t, peer, "Troy")
	peer.PatchJSON(path+"/board", mute).AssertNotFound()
}
