CREATE TABLE `notification_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`assignments_in_app` integer DEFAULT true NOT NULL,
	`assignment_email` integer DEFAULT false NOT NULL,
	`mention_email` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`kind` text NOT NULL,
	`board_id` text NOT NULL,
	`card_id` text,
	`comment_id` text,
	`created_at` integer NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`recipient_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_feed` ON `notifications` (`recipient_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_board` ON `notifications` (`board_id`);--> statement-breakpoint
CREATE INDEX `notification_card` ON `notifications` (`card_id`);--> statement-breakpoint
CREATE INDEX `notification_comment` ON `notifications` (`comment_id`);--> statement-breakpoint
ALTER TABLE `boards` ADD `assignee_id` text;