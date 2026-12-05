/** Verify PostgREST acknowledged exactly one durable row; never infer success from a null error. */
export function requireExtractionWrite(
  result: { data: unknown; error: unknown },
  operation: string,
  expectedId?: string,
): void {
  if (result.error || !Array.isArray(result.data) || result.data.length !== 1) {
    throw new Error(operation + "_unconfirmed");
  }
  const row = result.data[0] as { id?: unknown } | null;
  if (!row || typeof row.id !== "string" || !row.id || (expectedId !== undefined && row.id !== expectedId)) {
    throw new Error(operation + "_unconfirmed");
  }
}
