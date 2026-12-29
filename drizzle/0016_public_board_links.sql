ALTER TABLE `boards` ADD `public_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `board_public_id` ON `boards` (`public_id`);