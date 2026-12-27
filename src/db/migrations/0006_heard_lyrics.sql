ALTER TABLE `lyrics` ADD `is_heard` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `lyrics` SET `checked_at` = 0 WHERE `synced` IS NULL;
