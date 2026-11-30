/** A manager's request that the rules do not allow. The message is safe to show them. */
export class ActionRefused extends Error {}

/** The pipeline stopped without saving. The message says why and what to do. */
export class PipelineError extends Error {}
