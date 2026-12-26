ALTER TABLE `songs` ADD `stamp` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `songs_path_unique` ON `songs` (`path`);