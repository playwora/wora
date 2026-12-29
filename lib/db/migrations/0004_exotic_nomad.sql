CREATE TABLE `playlist_songs` (
	`playlist` integer NOT NULL,
	`song` integer NOT NULL,
	`added` integer NOT NULL,
	PRIMARY KEY(`playlist`, `song`),
	FOREIGN KEY (`playlist`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`song`) REFERENCES `songs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `playlists` DROP COLUMN `description`;--> statement-breakpoint
ALTER TABLE `playlists` DROP COLUMN `cover`;--> statement-breakpoint
INSERT INTO `playlists` (`name`) VALUES ('Favourites');
