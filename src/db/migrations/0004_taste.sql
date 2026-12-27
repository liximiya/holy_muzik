CREATE TABLE `advice` (
	`id` text PRIMARY KEY NOT NULL,
	`asked_at` integer NOT NULL,
	`answer` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mixes` (
	`id` text PRIMARY KEY NOT NULL,
	`made_at` integer NOT NULL,
	`names` text NOT NULL,
	`artwork_url` text,
	`tracks` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `opinions` (
	`id` text PRIMARY KEY NOT NULL,
	`verdict` text NOT NULL,
	`name` text NOT NULL,
	`artwork_url` text,
	`said_at` integer NOT NULL
);
