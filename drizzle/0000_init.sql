CREATE TABLE `cells` (
	`row_id` text NOT NULL,
	`column_id` text NOT NULL,
	`table_id` text NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`status` text,
	`source` text,
	`detail` text,
	`run_id` text,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	PRIMARY KEY(`row_id`, `column_id`)
);
--> statement-breakpoint
CREATE INDEX `cells_table_idx` ON `cells` (`table_id`);--> statement-breakpoint
CREATE INDEX `cells_column_idx` ON `cells` (`column_id`);--> statement-breakpoint
CREATE TABLE `columns` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`config` text DEFAULT '{}' NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`setup_needed` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `columns_table_idx` ON `columns` (`table_id`);--> statement-breakpoint
CREATE TABLE `data_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `data_tables_org_idx` ON `data_tables` (`org_id`,`owner_id`);--> statement-breakpoint
CREATE TABLE `rows` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rows_table_idx` ON `rows` (`table_id`,`position`);--> statement-breakpoint
CREATE TABLE `run_counts` (
	`run_id` text NOT NULL,
	`table_id` text NOT NULL,
	`source` text NOT NULL,
	`found` integer DEFAULT 0 NOT NULL,
	`not_found` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`errors` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`run_id`, `source`)
);
--> statement-breakpoint
CREATE INDEX `run_counts_table_idx` ON `run_counts` (`table_id`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`column_id` text NOT NULL,
	`column_name` text NOT NULL,
	`user_id` text NOT NULL,
	`user_email` text NOT NULL,
	`trigger` text NOT NULL,
	`cell_count` integer NOT NULL,
	`started_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `runs_table_idx` ON `runs` (`table_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
