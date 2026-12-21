// The anonymous read must exactly equal the published subset of the service
// read. Status, identities, duplicates and omissions are all meaningful.
export function assertPublishedInteractionRead(interactions, anonInteractions) {
  const publishedIds = new Set(
    interactions.filter((row) => row.review_status === 'published').map((row) => row.id),
  )
  if (
    anonInteractions.length !== publishedIds.size ||
    new Set(anonInteractions.map((row) => row.id)).size !== anonInteractions.length ||
    anonInteractions.some((row) => row.review_status !== 'published' || !publishedIds.has(row.id))
  ) {
    throw new Error('anonymous Clinical interaction read differs from the published corpus')
  }
}
