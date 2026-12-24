import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Agents read a whole set of notes into their context, so it has to stay short. */
export const AGENT_MEMORY_MAX_LENGTH = 20_000;

/** One project's notes, or the notes for the whole device when no project is named. */
export const AgentMemoryScope = Schema.Struct({ projectId: Schema.optionalKey(ProjectId) });
export type AgentMemoryScope = typeof AgentMemoryScope.Type;

export const AgentMemoryNotes = Schema.Struct({ notes: Schema.String });
export type AgentMemoryNotes = typeof AgentMemoryNotes.Type;

export const AgentMemoryWriteInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  notes: Schema.String.check(Schema.isMaxLength(AGENT_MEMORY_MAX_LENGTH)),
  /** The notes this edit started from. Refused when an agent has changed them since. */
  previousNotes: Schema.String,
});
export type AgentMemoryWriteInput = typeof AgentMemoryWriteInput.Type;

/** One line, because each note is one list item in the file. */
export const AgentMemoryNote = TrimmedNonEmptyString.check(
  Schema.isMaxLength(1_000),
  Schema.isPattern(/^[^\r\n]*$/),
);

const AgentMemoryFailure = Schema.Literals([
  "changed",
  "full",
  "noteNotFound",
  "readFailed",
  "writeFailed",
]);
export type AgentMemoryFailure = typeof AgentMemoryFailure.Type;

const FAILURE_MESSAGES: Record<AgentMemoryFailure, string> = {
  changed: "The notes changed since they were read.",
  full: "The notes are full. Replace or shorten an old note first.",
  noteNotFound: "The note to replace was not found. Read the notes again and copy it exactly.",
  readFailed: "The notes could not be read.",
  writeFailed: "The notes could not be saved.",
};

export class AgentMemoryError extends Schema.TaggedError<AgentMemoryError>()("AgentMemoryError", {
  reason: AgentMemoryFailure,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return FAILURE_MESSAGES[this.reason];
  }
}
