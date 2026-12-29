ALTER TABLE `boards` ADD `organization_id` text REFERENCES organization(id);--> statement-breakpoint
CREATE INDEX `board_organization` ON `boards` (`organization_id`,`updated_at`);--> statement-breakpoint
-- Never guess the destination when there are multiple organizations.
UPDATE boards SET organization_id = (SELECT id FROM organization LIMIT 1)
WHERE organization_id IS NULL AND (SELECT count(*) FROM organization) = 1;
