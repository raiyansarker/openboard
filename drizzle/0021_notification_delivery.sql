CREATE TABLE `activity_mail` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`kind` text NOT NULL,
	`board_id` text NOT NULL,
	`card_id` text,
	`comment_id` text,
	`created_at` integer NOT NULL,
	`digest_at` integer NOT NULL,
	FOREIGN KEY (`recipient_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `activity_mail_digest` ON `activity_mail` (`digest_at`,`recipient_id`);--> statement-breakpoint
CREATE TABLE `board_notification_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`member_id` text NOT NULL,
	`board_id` text NOT NULL,
	`mute_assignments` integer DEFAULT false NOT NULL,
	`mute_emails` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `board_preference` ON `board_notification_settings` (`member_id`,`board_id`);--> statement-breakpoint
ALTER TABLE `notification_preferences` ADD `digest_zone` text;