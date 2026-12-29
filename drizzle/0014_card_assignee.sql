ALTER TABLE `cards` ADD `assignee_id` text;--> statement-breakpoint
CREATE INDEX `card_assignee` ON `cards` (`assignee_id`,`board_id`);