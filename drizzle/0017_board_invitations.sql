CREATE TABLE `board_guests` (
	`id` text PRIMARY KEY NOT NULL,
	`board_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`inviter_id` text NOT NULL,
	`user_id` text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inviter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `board_guest_email` ON `board_guests` (`board_id`,`email`);--> statement-breakpoint
CREATE INDEX `guest_inbox` ON `board_guests` (`email`);--> statement-breakpoint
CREATE TABLE `invitation_mail` (
	`id` text PRIMARY KEY NOT NULL,
	`invitation_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`recipient_hash` text NOT NULL,
	`queued_at` integer NOT NULL,
	`status` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mail_by_invitation` ON `invitation_mail` (`invitation_id`,`queued_at`);--> statement-breakpoint
CREATE INDEX `mail_by_sender` ON `invitation_mail` (`sender_id`,`queued_at`);--> statement-breakpoint
CREATE INDEX `mail_by_recipient` ON `invitation_mail` (`recipient_hash`,`queued_at`);--> statement-breakpoint
CREATE INDEX `mail_expiry` ON `invitation_mail` (`queued_at`);
