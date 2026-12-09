export function generationSummary(result) {
  const skippedCount = result.skippedUnconfiguredMedicationCount ?? 0
  const skippedNote = skippedCount > 0
    ? ` Skipped ${skippedCount} active medication${skippedCount === 1 ? '' : 's'} without a schedule version; no schedule was inferred.`
    : ''

  if (result.candidates === 0) {
    return `No recognized scheduled doses were found in this date range.${skippedNote} Existing dose history was left unchanged.`
  }

  const duplicates = result.candidates - result.inserted
  const duplicateNote = duplicates > 0 ? ` ${duplicates} existing occurrence${duplicates === 1 ? ' was' : 's were'} preserved.` : ''
  return `Generated ${result.inserted} new dose occurrence${result.inserted === 1 ? '' : 's'}.${duplicateNote}${skippedNote}`
}
