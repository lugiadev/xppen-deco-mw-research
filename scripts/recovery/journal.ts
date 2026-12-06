// origin: new
import { Database } from "bun:sqlite";

export type Event = { kind: string; value: string };

export class Journal {
	constructor(private readonly path: string) {}

	exclusive<T>(run: (events: Event[], append: (event: Event) => void) => T): T {
		const lock = new Database(this.path + ".lock");
		try {
			lock.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
			const db = new Database(this.path);
			try {
				db.exec(`PRAGMA synchronous = FULL;
					CREATE TABLE IF NOT EXISTS journal (
						id INTEGER PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL
					) STRICT;
					CREATE TRIGGER IF NOT EXISTS journalNoUpdate BEFORE UPDATE ON journal
						BEGIN SELECT RAISE(ABORT, 'append only'); END;
					CREATE TRIGGER IF NOT EXISTS journalNoDelete BEFORE DELETE ON journal
						BEGIN SELECT RAISE(ABORT, 'append only'); END;`);
				const events = db.query<Event, []>("SELECT kind, value FROM journal ORDER BY id").all();
				const insert = db.prepare("INSERT INTO journal(kind, value) VALUES (?, ?)");
				try {
					return run(events, (event) => { insert.run(event.kind, event.value); });
				} finally {
					insert.finalize();
				}
			} finally {
				db.close(true);
			}
		} finally {
			lock.close(true);
		}
	}
}
