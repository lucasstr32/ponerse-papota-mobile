CREATE TABLE `alternatives` (
	`exercise_id` text NOT NULL,
	`alternative_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`exercise_id`, `alternative_id`),
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`alternative_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "alternatives_position_check" CHECK("alternatives"."position" >= 0),
	CONSTRAINT "alternatives_distinct_check" CHECK("alternatives"."exercise_id" <> "alternatives"."alternative_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alternatives_position_unique` ON `alternatives` (`exercise_id`,`position`);--> statement-breakpoint
CREATE TABLE `app_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`program_id` text NOT NULL,
	`name` text NOT NULL,
	`weeks` integer DEFAULT 4 NOT NULL,
	`deload_week` integer,
	`rir_by_week` text NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text,
	`ref_one_rm` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "blocks_weeks_check" CHECK("blocks"."weeks" BETWEEN 1 AND 52),
	CONSTRAINT "blocks_deload_week_check" CHECK("blocks"."deload_week" IS NULL OR ("blocks"."deload_week" >= 0 AND "blocks"."deload_week" < "blocks"."weeks"))
);
--> statement-breakpoint
CREATE INDEX `blocks_program_idx` ON `blocks` (`program_id`);--> statement-breakpoint
CREATE TABLE `days` (
	`id` text PRIMARY KEY NOT NULL,
	`program_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`weekday` integer,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "days_position_check" CHECK("days"."position" >= 0),
	CONSTRAINT "days_weekday_check" CHECK("days"."weekday" IS NULL OR "days"."weekday" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE INDEX `days_program_position_idx` ON `days` (`program_id`,`position`);--> statement-breakpoint
CREATE TABLE `exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`primary_group` text NOT NULL,
	`secondary_groups` text DEFAULT '[]' NOT NULL,
	`equipment` text NOT NULL,
	`increment` real NOT NULL,
	`unit` text DEFAULT 'reps' NOT NULL,
	`bodyweight` integer DEFAULT 0 NOT NULL,
	`from_floor` integer DEFAULT 0 NOT NULL,
	`unilateral` integer DEFAULT 0 NOT NULL,
	`is_base` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`technique_note` text DEFAULT '' NOT NULL,
	`video_url` text,
	CONSTRAINT "exercises_id_check" CHECK("exercises"."id" GLOB '[a-z]*'),
	CONSTRAINT "exercises_primary_group_check" CHECK("exercises"."primary_group" IN ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'posterior', 'glutes', 'calves', 'core', 'power', 'fullBody')),
	CONSTRAINT "exercises_equipment_check" CHECK("exercises"."equipment" IN ('barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'other')),
	CONSTRAINT "exercises_unit_check" CHECK("exercises"."unit" IN ('reps', 'seconds', 'meters')),
	CONSTRAINT "exercises_increment_check" CHECK("exercises"."increment" >= 0)
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`exercise_id` text,
	`type` text NOT NULL,
	`kg` real,
	`reps` integer,
	`bodyweight_multiple` real,
	`deadline` text,
	`achieved_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "goals_type_check" CHECK("goals"."type" IN ('strength', 'reps', 'frequency', 'bodyweight')),
	CONSTRAINT "goals_strength_check" CHECK("goals"."type" <> 'strength' OR ("goals"."exercise_id" IS NOT NULL AND "goals"."kg" IS NOT NULL AND "goals"."kg" > 0 AND "goals"."reps" IS NOT NULL AND "goals"."reps" >= 1))
);
--> statement-breakpoint
CREATE INDEX `goals_exercise_idx` ON `goals` (`exercise_id`);--> statement-breakpoint
CREATE TABLE `programs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `programs_one_active` ON `programs` (`active`) WHERE "programs"."active" = 1;--> statement-breakpoint
CREATE TABLE `slots` (
	`uid` text PRIMARY KEY NOT NULL,
	`day_id` text NOT NULL,
	`exercise_id` text NOT NULL,
	`position` integer NOT NULL,
	`mode` text NOT NULL,
	`sets` integer NOT NULL,
	`rep_min` integer NOT NULL,
	`rep_max` integer NOT NULL,
	`kg` real,
	`increment` real,
	`warmup` text DEFAULT 'none' NOT NULL,
	`rest_seconds` integer NOT NULL,
	`superset_group` text,
	`rir_target` text,
	`note` text DEFAULT '' NOT NULL,
	`weeks` text DEFAULT '' NOT NULL,
	`offset_kg` real DEFAULT 0 NOT NULL,
	`reset_at` text,
	`auto_deload` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`day_id`) REFERENCES `days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "slots_position_check" CHECK("slots"."position" >= 0),
	CONSTRAINT "slots_mode_check" CHECK("slots"."mode" IN ('range', 'linear', 'wave', 'free')),
	CONSTRAINT "slots_warmup_check" CHECK("slots"."warmup" IN ('none', 'one', 'full')),
	CONSTRAINT "slots_sets_check" CHECK("slots"."sets" BETWEEN 1 AND 20),
	CONSTRAINT "slots_rep_min_check" CHECK("slots"."rep_min" >= 1),
	CONSTRAINT "slots_rep_max_check" CHECK("slots"."rep_max" BETWEEN "slots"."rep_min" AND 999),
	CONSTRAINT "slots_increment_check" CHECK("slots"."increment" IS NULL OR "slots"."increment" >= 0),
	CONSTRAINT "slots_rest_seconds_check" CHECK("slots"."rest_seconds" BETWEEN 0 AND 900)
);
--> statement-breakpoint
CREATE INDEX `slots_day_position_idx` ON `slots` (`day_id`,`position`);--> statement-breakpoint
CREATE INDEX `slots_exercise_idx` ON `slots` (`exercise_id`);