-- Membership supersedes any one-board grants. Leaving the team later must
-- not reactivate access through an old guest link.
CREATE TRIGGER IF NOT EXISTS board_guest_joined_team AFTER INSERT ON member
BEGIN
  DELETE FROM board_guests
  WHERE board_id IN (SELECT id FROM boards WHERE organization_id = NEW.organization_id)
    AND (user_id = NEW.user_id OR email = (SELECT lower(email) FROM user WHERE id = NEW.user_id));
END;--> statement-breakpoint
-- These triggers also cover Better Auth's separate leave and remove endpoints.
CREATE TRIGGER IF NOT EXISTS cancel_departing_invitations AFTER DELETE ON member
BEGIN
  UPDATE invitation SET status = 'canceled'
  WHERE inviter_id = OLD.user_id AND organization_id = OLD.organization_id AND status = 'pending';
  DELETE FROM board_guests WHERE inviter_id = OLD.user_id AND user_id IS NULL
    AND board_id IN (SELECT id FROM boards WHERE organization_id = OLD.organization_id);
END;--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS cancel_demoted_invitations AFTER UPDATE OF role ON member
WHEN instr(',' || NEW.role || ',', ',admin,') = 0 AND instr(',' || NEW.role || ',', ',owner,') = 0
BEGIN
  UPDATE invitation SET status = 'canceled'
  WHERE inviter_id = OLD.user_id AND organization_id = OLD.organization_id AND status = 'pending';
  DELETE FROM board_guests WHERE inviter_id = OLD.user_id AND user_id IS NULL
    AND board_id IN (SELECT id FROM boards WHERE organization_id = OLD.organization_id);
END;
--> statement-breakpoint
-- Better Auth checks ownership before changing a membership. Serialize the
-- final check with the write as well, in case two owners act concurrently.
CREATE TRIGGER keep_owner_on_role_change BEFORE UPDATE OF role ON member
WHEN instr(',' || OLD.role || ',', ',owner,') > 0
  AND instr(',' || NEW.role || ',', ',owner,') = 0
  AND NOT EXISTS (SELECT 1 FROM member WHERE organization_id = OLD.organization_id
    AND id <> OLD.id AND instr(',' || role || ',', ',owner,') > 0)
BEGIN
  SELECT RAISE(ABORT, 'An organization needs an owner');
END;--> statement-breakpoint
CREATE TRIGGER keep_owner_on_departure BEFORE DELETE ON member
WHEN instr(',' || OLD.role || ',', ',owner,') > 0
  AND EXISTS (SELECT 1 FROM organization WHERE id = OLD.organization_id)
  AND NOT EXISTS (SELECT 1 FROM member WHERE organization_id = OLD.organization_id
    AND id <> OLD.id AND instr(',' || role || ',', ',owner,') > 0)
BEGIN
  SELECT RAISE(ABORT, 'An organization needs an owner');
END;
