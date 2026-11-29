-- Which part of the app raised a nudge ("habit", "task", "manga-release"…),
-- so Settings → Notifications can say how many each sends and switch each off.
-- Null on rows from before the column, apart from the two it can be told from
-- what is already there.
ALTER TABLE `nudges` ADD `kind` text;--> statement-breakpoint
UPDATE `nudges` SET `kind` = 'habit' WHERE `habit_id` IS NOT NULL;--> statement-breakpoint
UPDATE `nudges` SET `kind` = 'task' WHERE `kind` IS NULL AND `task_id` IS NOT NULL;--> statement-breakpoint
-- The kinds switched off whose package has no switch of its own, as a JSON
-- array of ids, the way `hidden_providers` is stored.
ALTER TABLE `settings` ADD `nudge_kinds_off` text DEFAULT '[]' NOT NULL;
