CREATE TABLE `removals` (
	`key` text PRIMARY KEY NOT NULL,
	`removed_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `playlists` ADD `uid` text;--> statement-breakpoint
ALTER TABLE `playlists` ADD `named_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `playlists` ADD `cover_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `playlists` SET `uid` = lower(hex(randomblob(8)));
