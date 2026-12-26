ALTER TABLE `playlists` ADD `own_cover` text;--> statement-breakpoint
UPDATE `playlists` SET `artwork_url` = NULL WHERE `source` IS NULL;