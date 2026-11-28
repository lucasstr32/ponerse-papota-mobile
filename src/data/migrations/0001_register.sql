CREATE TABLE `adjustment_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`slot_uid` text NOT NULL,
	`session_id` text NOT NULL,
	`date` text NOT NULL,
	`rule` text NOT NULL,
	`offset_before` real NOT NULL,
	`offset_after` real NOT NULL,
	`accepted` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "adjustment_logs_rule_check" CHECK("rule" IN ('up', 'hold', 'down'))
);
--> statement-breakpoint
CREATE INDEX `adjustment_logs_session_idx` ON `adjustment_logs` (`session_id`);--> statement-breakpoint
CREATE INDEX `adjustment_logs_slot_idx` ON `adjustment_logs` (`slot_uid`);--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`slot_uid` text,
	`exercise_id` text NOT NULL,
	`replaces_slot_uid` text,
	`exercise_name` text NOT NULL,
	`mode` text NOT NULL,
	`rest_seconds` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`unit` text NOT NULL,
	`increment` real NOT NULL,
	`engine_info` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "entries_position_check" CHECK("position" >= 0),
	CONSTRAINT "entries_mode_check" CHECK("mode" IN ('range', 'linear', 'wave', 'free')),
	CONSTRAINT "entries_unit_check" CHECK("unit" IN ('reps', 'seconds', 'meters')),
	CONSTRAINT "entries_rest_seconds_check" CHECK("rest_seconds" BETWEEN 0 AND 900),
	CONSTRAINT "entries_increment_check" CHECK("increment" >= 0)
);
--> statement-breakpoint
CREATE INDEX `entries_session_position_idx` ON `entries` (`session_id`,`position`);--> statement-breakpoint
CREATE INDEX `entries_exercise_idx` ON `entries` (`exercise_id`);--> statement-breakpoint
CREATE INDEX `entries_slot_idx` ON `entries` (`slot_uid`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`date` text NOT NULL,
	`program_id` text NOT NULL,
	`block_id` text,
	`block_week` integer,
	`block_week_deload` integer,
	`day_id` text NOT NULL,
	`day_name` text NOT NULL,
	`finished` integer DEFAULT 0 NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text,
	`note` text DEFAULT '' NOT NULL,
	`srpe` integer,
	CONSTRAINT "sessions_block_week_check" CHECK("block_week" IS NULL OR "block_week" >= 0),
	CONSTRAINT "sessions_block_week_deload_check" CHECK(("block_week" IS NULL) = ("block_week_deload" IS NULL)),
	CONSTRAINT "sessions_block_id_check" CHECK(("block_id" IS NULL) = ("block_week" IS NULL)),
	CONSTRAINT "sessions_srpe_check" CHECK("srpe" IS NULL OR "srpe" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_created_at_unique` ON `sessions` (`created_at`);--> statement-breakpoint
CREATE TABLE `set_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`position` integer NOT NULL,
	`type` text NOT NULL,
	`target_kg` real,
	`target_reps` text NOT NULL,
	`kg` real,
	`reps` integer,
	`rir` integer,
	`done` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`is_pr` integer DEFAULT 0 NOT NULL,
	`completed_at` text,
	`video_uri` text,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "set_logs_position_check" CHECK("position" >= 0),
	CONSTRAINT "set_logs_type_check" CHECK("type" IN ('warmup', 'work', 'control')),
	CONSTRAINT "set_logs_reps_check" CHECK("reps" IS NULL OR "reps" BETWEEN 0 AND 999),
	CONSTRAINT "set_logs_rir_check" CHECK("rir" IS NULL OR "rir" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE INDEX `set_logs_entry_position_idx` ON `set_logs` (`entry_id`,`position`);