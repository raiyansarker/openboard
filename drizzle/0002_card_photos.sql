CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL,
	`comment_id` text,
	`mime` text NOT NULL,
	`data` blob NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `photo_card` ON `photos` (`card_id`);--> statement-breakpoint
CREATE INDEX `photo_comment` ON `photos` (`comment_id`);