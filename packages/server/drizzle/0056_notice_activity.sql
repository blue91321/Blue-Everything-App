-- Whether the agent may look at what is on the screen: which window is in front,
-- its title, and which games are running. Off, it reports only whether you are
-- at the PC (keyboard, mouse, sound) and the server keeps no window names.
-- On by default, which is how every install behaved before this column.
ALTER TABLE `settings` ADD `notice_activity` integer DEFAULT 1 NOT NULL;
