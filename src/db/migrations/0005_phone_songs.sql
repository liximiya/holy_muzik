CREATE TABLE `phone_songs` (
	`track_id` text PRIMARY KEY NOT NULL,
	`title` text,
	`artist` text,
	`own_cover` text,
	`is_hidden` integer DEFAULT false NOT NULL
);
