import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {type Action, applyAction, emptyState, localDate, type State, validateState} from '@lifesilo/core';

export const RECORD_FILE = 'household.json';

/**
 * The household record on disk: one JSON file in a data folder. Changes are applied one at a
 * time, and each is written to a temporary file and renamed over the record, so a crash part way
 * through a write never leaves half a file.
 */
export class HouseholdStore {
  readonly file: string;
  private state: State = emptyState();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly dataDir: string, private readonly today: () => string = () => localDate()) {
    this.file = path.join(dataDir, RECORD_FILE);
  }

  /** Reads the record, or starts an empty one when the folder has none yet. */
  async load(): Promise<void> {
    const raw = await readFile(this.file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    this.state = raw === null ? emptyState() : validateState(JSON.parse(raw));
  }

  current(): State {
    return this.state;
  }

  date(): string {
    return this.today();
  }

  apply(action: Action): Promise<State> {
    return this.serial(async () => this.write(applyAction(this.state, action, this.today())));
  }

  /** Replaces the whole record with an imported one, after checking it. */
  replace(value: unknown): Promise<State> {
    return this.serial(async () => this.write(validateState(value)));
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(next: State): Promise<State> {
    await mkdir(this.dataDir, {recursive: true});
    const temp = `${this.file}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`);
    await rename(temp, this.file);
    this.state = next;
    return next;
  }
}
